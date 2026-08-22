import type { WorkspaceRemote } from './workspace-remote.ts';
import type { GitlabWorkspaceRef } from '@/domain/workspace-model.ts';
import { decodeUtf8Base64, encodeUtf8Base64 } from '@/adapters/utf8-base64.ts';
import {
	joinWorkspacePath,
	normalizeGitlabOrigin,
	normalizeWorkspacePath,
} from '@/domain/workspace-model.ts';

export { DEFAULT_GITLAB_ORIGIN, normalizeGitlabOrigin } from '@/domain/workspace-model.ts';

export const MAX_GITLAB_TREE_PAGES = 100;
export const GITLAB_TREE_PER_PAGE = 100;

/**
 * Continues GitLab tree paging from raw page size so connectors that drop x-next-page still work.
 */
export function hasAnotherGitlabTreePage(
	pageItemCount: number,
	perPage = GITLAB_TREE_PER_PAGE,
): boolean {
	return pageItemCount >= perPage;
}

export interface GitlabTreeEntry {
	path: string;
	sha: string;
	type: 'blob' | 'tree';
}

export interface GitlabFileContent {
	path: string;
	sha: string;
	content: string;
}

export interface GitlabWriteFileInput {
	path: string;
	content: string;
	message: string;
	sha?: string;
	branch: string;
}

export interface GitlabApiOptions {
	fetchImpl?: typeof fetch;
	/** Full API root including /api/v4. Overrides the origin on the workspace ref. */
	baseUrl?: string;
	token?: string;
}

/**
 * Returns the GitLab REST API root for a hosted instance.
 */
export function gitlabApiBaseUrl(origin: string): string {
	return `${normalizeGitlabOrigin(origin)}/api/v4`;
}

/**
 * URL-encodes a GitLab project path, including subgroups.
 */
export function encodeGitlabProjectId(projectPath: string): string {
	return encodeURIComponent(normalizeWorkspacePath(projectPath));
}

/**
 * Thin GitLab repository client for gitlab.com and self-hosted instances.
 */
export function createGitlabApi(
	options: GitlabApiOptions = {},
): WorkspaceRemote<GitlabWorkspaceRef> & { joinRoot: (ref: GitlabWorkspaceRef, relativePath: string) => string } {
	const fetchImpl = options.fetchImpl ?? fetch;

	function apiRoot(ref: GitlabWorkspaceRef): string {
		return (options.baseUrl ?? gitlabApiBaseUrl(ref.origin)).replace(/\/$/, '');
	}

	function headers(): HeadersInit {
		const result: Record<string, string> = {
			Accept: 'application/json',
		};
		if (options.token) {
			result['PRIVATE-TOKEN'] = options.token;
		}
		return result;
	}

	async function requestJson<T>(url: string, init: RequestInit = {}): Promise<{ body: T; headers: Headers }> {
		let response: Response;
		try {
			response = await fetchImpl(url, {
				...init,
				headers: {
					...headers(),
					...(init.headers ?? {}),
				},
			});
		}
		catch(error) {
			const detail = error instanceof Error ? error.message : String(error);
			throw new Error(
				`GitLab request failed (${detail}). Hosted instances must allow CORS from this app origin, or put the API behind a same-origin proxy.`,
			);
		}
		if (!response.ok) {
			const detail = await readErrorDetail(response);
			throw new Error(`GitLab API ${response.status}: ${detail}`);
		}
		return {
			body: await response.json() as T,
			headers: response.headers,
		};
	}

	async function listWorkspaceFiles(ref: GitlabWorkspaceRef): Promise<GitlabTreeEntry[]> {
		const prefix = normalizeWorkspacePath(ref.rootPath);
		const collected: GitlabTreeEntry[] = [];
		let page = 1;
		let pagesFetched = 0;
		let pageItemCount = 0;
		do {
			if (pagesFetched >= MAX_GITLAB_TREE_PAGES) {
				throw new Error('GitLab tree listing exceeded the page limit; use a smaller workspace directory.');
			}
			pagesFetched += 1;
			const params = new URLSearchParams({
				ref: ref.ref,
				recursive: 'true',
				per_page: String(GITLAB_TREE_PER_PAGE),
				page: String(page),
			});
			if (prefix.length > 0) {
				params.set('path', prefix);
			}
			const url = `${apiRoot(ref)}/projects/${encodeGitlabProjectId(ref.projectPath)}/repository/tree?${params.toString()}`;
			const { body } = await requestJson<Array<{
				path?: string;
				id?: string;
				type?: string;
			}>>(url);
			pageItemCount = Array.isArray(body) ? body.length : 0;
			for (const entry of body) {
				if (entry.type !== 'blob' || typeof entry.path !== 'string' || typeof entry.id !== 'string') {
					continue;
				}
				if (prefix.length > 0 && entry.path !== prefix && !entry.path.startsWith(`${prefix}/`)) {
					continue;
				}
				collected.push({
					path: entry.path,
					sha: entry.id,
					type: 'blob',
				});
			}
			page += 1;
		} while (hasAnotherGitlabTreePage(pageItemCount, GITLAB_TREE_PER_PAGE));
		return collected;
	}

	async function readFile(ref: GitlabWorkspaceRef, path: string): Promise<GitlabFileContent> {
		const encodedPath = encodeURIComponent(normalizeWorkspacePath(path));
		const url = `${apiRoot(ref)}/projects/${encodeGitlabProjectId(ref.projectPath)}/repository/files/${encodedPath}?ref=${encodeURIComponent(ref.ref)}`;
		const { body } = await requestJson<{
			file_path?: string;
			encoding?: string;
			content?: string;
			last_commit_id?: string;
			blob_id?: string;
		}>(url);
		if (body.encoding !== 'base64' || typeof body.content !== 'string') {
			throw new Error(`GitLab file "${path}" is not a readable text blob.`);
		}
		return {
			path: body.file_path ?? path,
			sha: body.last_commit_id ?? body.blob_id ?? '',
			content: decodeUtf8Base64(body.content),
		};
	}

	async function writeFile(
		ref: GitlabWorkspaceRef,
		input: GitlabWriteFileInput,
	): Promise<{ sha: string; path: string }> {
		const encodedPath = encodeURIComponent(normalizeWorkspacePath(input.path));
		const url = `${apiRoot(ref)}/projects/${encodeGitlabProjectId(ref.projectPath)}/repository/files/${encodedPath}`;
		const payload = {
			branch: input.branch,
			content: encodeUtf8Base64(input.content),
			encoding: 'base64',
			commit_message: input.message,
			last_commit_id: input.sha,
		};
		await requestJson<{ file_path?: string }>(url, {
			method: input.sha ? 'PUT' : 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload),
		});
		const latest = await readFile(ref, input.path);
		return {
			sha: latest.sha,
			path: latest.path,
		};
	}

	return {
		listWorkspaceFiles,
		readFile,
		writeFile,
		joinRoot(ref: GitlabWorkspaceRef, relativePath: string): string {
			return joinWorkspacePath(ref.rootPath, relativePath);
		},
	};
}

async function readErrorDetail(response: Response): Promise<string> {
	try {
		const body = await response.json() as { message?: string | Record<string, unknown>; error?: string };
		if (typeof body.message === 'string') {
			return body.message;
		}
		if (body.message && typeof body.message === 'object') {
			return JSON.stringify(body.message);
		}
		return body.error ?? response.statusText;
	}
	catch {
		return response.statusText;
	}
}
