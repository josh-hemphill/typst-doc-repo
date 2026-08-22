import type { WorkspaceRemote } from './workspace-remote.ts';
import type { GithubWorkspaceRef } from '@/domain/workspace-model.ts';
import { decodeUtf8Base64, encodeUtf8Base64 } from '@/adapters/utf8-base64.ts';
import { joinWorkspacePath, normalizeWorkspacePath } from '@/domain/workspace-model.ts';

export { decodeUtf8Base64, encodeUtf8Base64 } from '@/adapters/utf8-base64.ts';

export interface GithubTreeEntry {
	path: string;
	sha: string;
	type: 'blob' | 'tree';
}

export interface GithubFileContent {
	path: string;
	sha: string;
	content: string;
}

export interface GithubWriteFileInput {
	path: string;
	content: string;
	message: string;
	sha?: string;
	branch: string;
}

export interface GithubApiOptions {
	fetchImpl?: typeof fetch;
	baseUrl?: string;
	token?: string;
}

/**
 * Thin GitHub Contents/Trees client used by the workspace adapter.
 */
export function createGithubApi(
	options: GithubApiOptions = {},
): WorkspaceRemote<GithubWorkspaceRef> & { joinRoot: (ref: GithubWorkspaceRef, relativePath: string) => string } {
	const fetchImpl = options.fetchImpl ?? fetch;
	const baseUrl = (options.baseUrl ?? 'https://api.github.com').replace(/\/$/, '');

	function headers(): HeadersInit {
		const result: Record<string, string> = {
			'Accept': 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28',
		};
		if (options.token) {
			result.Authorization = `Bearer ${options.token}`;
		}
		return result;
	}

	async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
		const response = await fetchImpl(`${baseUrl}${path}`, {
			...init,
			headers: {
				...headers(),
				...(init.headers ?? {}),
			},
		});
		if (!response.ok) {
			const detail = await readErrorDetail(response);
			throw new Error(`GitHub API ${response.status}: ${detail}`);
		}
		return await response.json() as T;
	}

	async function listWorkspaceFiles(ref: GithubWorkspaceRef): Promise<GithubTreeEntry[]> {
		const tree = await requestJson<{
			tree?: Array<{ path?: string; sha?: string; type?: string }>;
			truncated?: boolean;
		}>(`/repos/${ref.owner}/${ref.repo}/git/trees/${encodeURIComponent(ref.ref)}?recursive=1`);
		if (tree.truncated) {
			throw new Error('GitHub tree listing was truncated; use a smaller workspace directory.');
		}
		const prefix = normalizeWorkspacePath(ref.rootPath);
		return (tree.tree ?? [])
			.filter((entry) => entry.type === 'blob' && typeof entry.path === 'string' && typeof entry.sha === 'string')
			.filter((entry) => prefix.length === 0 || entry.path === prefix || entry.path!.startsWith(`${prefix}/`))
			.map((entry) => ({
				path: entry.path!,
				sha: entry.sha!,
				type: 'blob' as const,
			}));
	}

	async function readFile(ref: GithubWorkspaceRef, path: string): Promise<GithubFileContent> {
		const encodedPath = normalizeWorkspacePath(path).split('/').map(encodeURIComponent).join('/');
		const payload = await requestJson<{ content?: string; encoding?: string; sha?: string; path?: string }>(
			`/repos/${ref.owner}/${ref.repo}/contents/${encodedPath}?ref=${encodeURIComponent(ref.ref)}`,
		);
		if (payload.encoding !== 'base64' || typeof payload.content !== 'string' || typeof payload.sha !== 'string') {
			throw new Error(`GitHub file "${path}" is not a readable text blob.`);
		}
		return {
			path: payload.path ?? path,
			sha: payload.sha,
			content: decodeUtf8Base64(payload.content),
		};
	}

	async function writeFile(
		ref: GithubWorkspaceRef,
		input: GithubWriteFileInput,
	): Promise<{ sha: string; path: string }> {
		const encodedPath = normalizeWorkspacePath(input.path).split('/').map(encodeURIComponent).join('/');
		const payload = await requestJson<{ content?: { sha?: string; path?: string } }>(
			`/repos/${ref.owner}/${ref.repo}/contents/${encodedPath}`,
			{
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					message: input.message,
					content: encodeUtf8Base64(input.content),
					branch: input.branch,
					sha: input.sha,
				}),
			},
		);
		if (!payload.content?.sha) {
			throw new Error(`GitHub write for "${input.path}" did not return a blob SHA.`);
		}
		return {
			sha: payload.content.sha,
			path: payload.content.path ?? input.path,
		};
	}

	return {
		listWorkspaceFiles,
		readFile,
		writeFile,
		joinRoot(ref: GithubWorkspaceRef, relativePath: string): string {
			return joinWorkspacePath(ref.rootPath, relativePath);
		},
	};
}

async function readErrorDetail(response: Response): Promise<string> {
	try {
		const body = await response.json() as { message?: string };
		return body.message ?? response.statusText;
	}
	catch {
		return response.statusText;
	}
}
