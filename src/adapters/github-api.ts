import type {
	WorkspaceRemote,
	WorkspaceRemoteCommitInput,
	WorkspaceRemoteCommitResult,
} from './workspace-remote.ts';
import type { GithubWorkspaceRef } from '@/domain/workspace-model.ts';
import { FetchJsonError, fetchJsonWithRetry } from '@/adapters/http.ts';
import { decodeUtf8Base64, encodeUtf8Base64 } from '@/adapters/utf8-base64.ts';
import { corsFailureMessage, extractHttpStatus } from '@/domain/remote-error.ts';
import { joinWorkspacePath, normalizeWorkspacePath } from '@/domain/workspace-model.ts';

export { decodeUtf8Base64, encodeUtf8Base64 } from '@/adapters/utf8-base64.ts';

export const GITHUB_TRUNCATED_TREE_MESSAGE
	= 'GitHub tree listing was truncated; use a smaller workspace directory.';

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
	sleep?: (ms: number) => Promise<void>;
}

interface GithubTreePayload {
	sha?: string;
	truncated?: boolean;
	tree?: Array<{ path?: string; sha?: string; type?: string }>;
}

/**
 * Encodes a branch name for `/git/ref/heads/{branch}` including slashes.
 */
function encodeRefHeads(branch: string): string {
	return normalizeWorkspacePath(branch).split('/').map(encodeURIComponent).join('/');
}

/**
 * Thin GitHub Contents / Git Data client used by the workspace adapter.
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
		try {
			const { body } = await fetchJsonWithRetry<T>({
				url: `${baseUrl}${path}`,
				init: {
					...init,
					headers: {
						...headers(),
						...(init.headers ?? {}),
					},
				},
				fetchImpl,
				sleep: options.sleep,
			});
			return body;
		}
		catch(error) {
			if (error instanceof FetchJsonError) {
				throw new Error(`GitHub API ${error.status}: ${error.detail}`);
			}
			if (error instanceof TypeError) {
				throw new Error(corsFailureMessage('GitHub', error.message));
			}
			throw error;
		}
	}

	function blobsFromTree(
		tree: Array<{ path?: string; sha?: string; type?: string }> | undefined,
		pathFor: (path: string) => string,
	): GithubTreeEntry[] {
		return (tree ?? [])
			.filter((entry) => entry.type === 'blob' && typeof entry.path === 'string' && typeof entry.sha === 'string')
			.map((entry) => ({
				path: pathFor(entry.path!),
				sha: entry.sha!,
				type: 'blob' as const,
			}));
	}

	async function resolveWorkspaceTreeSha(ref: GithubWorkspaceRef, prefix: string): Promise<string> {
		const segments = prefix.split('/').filter(Boolean);
		let treeRef = encodeURIComponent(ref.ref);
		for (const segment of segments) {
			const node = await requestJson<GithubTreePayload>(`/repos/${ref.owner}/${ref.repo}/git/trees/${treeRef}`);
			const child = (node.tree ?? []).find((entry) => entry.type === 'tree' && entry.path === segment);
			if (typeof child?.sha !== 'string' || child.sha.length === 0) {
				throw new Error(`GitHub workspace directory "${prefix}" was not found.`);
			}
			treeRef = child.sha;
		}
		return treeRef;
	}

	async function listWorkspaceFiles(ref: GithubWorkspaceRef): Promise<GithubTreeEntry[]> {
		const prefix = normalizeWorkspacePath(ref.rootPath);
		const recursive = await requestJson<GithubTreePayload>(
			`/repos/${ref.owner}/${ref.repo}/git/trees/${encodeURIComponent(ref.ref)}?recursive=1`,
		);
		if (!recursive.truncated) {
			return blobsFromTree(recursive.tree, (path) => path)
				.filter((entry) => prefix.length === 0 || entry.path === prefix || entry.path.startsWith(`${prefix}/`));
		}
		if (prefix.length === 0) {
			throw new Error(GITHUB_TRUNCATED_TREE_MESSAGE);
		}
		const subtreeSha = await resolveWorkspaceTreeSha(ref, prefix);
		const subtree = await requestJson<GithubTreePayload>(
			`/repos/${ref.owner}/${ref.repo}/git/trees/${subtreeSha}?recursive=1`,
		);
		if (subtree.truncated) {
			throw new Error(GITHUB_TRUNCATED_TREE_MESSAGE);
		}
		return blobsFromTree(subtree.tree, (path) => joinWorkspacePath(prefix, path));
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

	/**
	 * Walks one path through non-recursive trees and returns the blob SHA when present.
	 */
	async function blobShaInTree(
		ref: GithubWorkspaceRef,
		treeSha: string,
		path: string,
		cache: Map<string, GithubTreePayload>,
	): Promise<string | undefined> {
		const segments = normalizeWorkspacePath(path).split('/').filter(Boolean);
		let current = treeSha;
		for (let index = 0; index < segments.length; index += 1) {
			let node = cache.get(current);
			if (!node) {
				node = await requestJson<GithubTreePayload>(`/repos/${ref.owner}/${ref.repo}/git/trees/${current}`);
				cache.set(current, node);
			}
			const segment = segments[index];
			const child = (node.tree ?? []).find((entry) => entry.path === segment);
			if (typeof child?.sha !== 'string' || child.sha.length === 0) {
				return undefined;
			}
			const isLast = index === segments.length - 1;
			if (isLast) {
				return child.type === 'blob' ? child.sha : undefined;
			}
			if (child.type !== 'tree') {
				return undefined;
			}
			current = child.sha;
		}
		return undefined;
	}

	/**
	 * Resolves current blob SHAs for Save paths, walking prefixes when the recursive tree is truncated.
	 */
	async function currentBlobShaByPath(
		ref: GithubWorkspaceRef,
		baseTree: string,
		paths: readonly string[],
	): Promise<Map<string, string>> {
		const needed = new Set(paths.map((path) => normalizeWorkspacePath(path)));
		const recursive = await requestJson<GithubTreePayload>(
			`/repos/${ref.owner}/${ref.repo}/git/trees/${baseTree}?recursive=1`,
		);
		const result = new Map<string, string>();
		for (const entry of blobsFromTree(recursive.tree, (path) => normalizeWorkspacePath(path))) {
			if (needed.has(entry.path)) {
				result.set(entry.path, entry.sha);
			}
		}
		if (!recursive.truncated) {
			return result;
		}
		const cache = new Map<string, GithubTreePayload>();
		for (const path of needed) {
			if (result.has(path)) {
				continue;
			}
			const sha = await blobShaInTree(ref, baseTree, path, cache);
			if (sha) {
				result.set(path, sha);
			}
		}
		return result;
	}

	/**
	 * Throws 409 when an update SHA drifted or a create path already exists.
	 */
	function assertUnchangedBlobs(
		files: WorkspaceRemoteCommitInput['files'],
		currentByPath: Map<string, string>,
	): void {
		for (const file of files) {
			const path = normalizeWorkspacePath(file.path);
			const currentSha = currentByPath.get(path);
			if (file.sha) {
				if (currentSha !== file.sha) {
					throw new Error(`GitHub API 409: "${path}" changed since it was loaded.`);
				}
				continue;
			}
			if (currentSha) {
				throw new Error(`GitHub API 409: "${path}" already exists.`);
			}
		}
	}

	/**
	 * Creates Git blobs first so Save can return SHAs without reading the new tree.
	 */
	async function createBlobs(
		ref: GithubWorkspaceRef,
		files: WorkspaceRemoteCommitInput['files'],
	): Promise<Array<{ path: string; sha: string }>> {
		return Promise.all(files.map(async(file) => {
			const path = normalizeWorkspacePath(file.path);
			const blob = await requestJson<{ sha?: string }>(
				`/repos/${ref.owner}/${ref.repo}/git/blobs`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						content: file.content,
						encoding: 'utf-8',
					}),
				},
			);
			if (typeof blob.sha !== 'string' || blob.sha.length === 0) {
				throw new Error(`GitHub create blob for "${path}" did not return a SHA.`);
			}
			return { path, sha: blob.sha };
		}));
	}

	async function writeCommit(
		ref: GithubWorkspaceRef,
		input: WorkspaceRemoteCommitInput,
	): Promise<WorkspaceRemoteCommitResult> {
		const refPayload = await requestJson<{ object?: { sha?: string } }>(
			`/repos/${ref.owner}/${ref.repo}/git/ref/heads/${encodeRefHeads(input.branch)}`,
		);
		const parentSha = refPayload.object?.sha;
		if (!parentSha) {
			throw new Error(`GitHub ref heads/${input.branch} did not return a commit SHA.`);
		}
		const parent = await requestJson<{ tree?: { sha?: string } }>(
			`/repos/${ref.owner}/${ref.repo}/git/commits/${parentSha}`,
		);
		const baseTree = parent.tree?.sha;
		if (!baseTree) {
			throw new Error(`GitHub commit ${parentSha} did not return a tree SHA.`);
		}
		const currentByPath = await currentBlobShaByPath(
			ref,
			baseTree,
			input.files.map((file) => file.path),
		);
		assertUnchangedBlobs(input.files, currentByPath);
		const writtenFiles = await createBlobs(ref, input.files);
		const createdTree = await requestJson<GithubTreePayload>(
			`/repos/${ref.owner}/${ref.repo}/git/trees`,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					base_tree: baseTree,
					tree: writtenFiles.map((file) => ({
						path: file.path,
						mode: '100644',
						type: 'blob',
						sha: file.sha,
					})),
				}),
			},
		);
		if (!createdTree.sha) {
			throw new Error('GitHub create tree did not return a SHA.');
		}
		const createdCommit = await requestJson<{ sha?: string }>(
			`/repos/${ref.owner}/${ref.repo}/git/commits`,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					message: input.message,
					tree: createdTree.sha,
					parents: [parentSha],
				}),
			},
		);
		if (!createdCommit.sha) {
			throw new Error('GitHub create commit did not return a SHA.');
		}
		try {
			await requestJson(
				`/repos/${ref.owner}/${ref.repo}/git/refs/heads/${encodeRefHeads(input.branch)}`,
				{
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						sha: createdCommit.sha,
						force: false,
					}),
				},
			);
		}
		catch(error) {
			const raw = error instanceof Error ? error.message : String(error);
			if (extractHttpStatus(error) === 422 && /fast.?forward/i.test(raw)) {
				throw new Error(`GitHub API 409: ${raw.replace(/^GitHub API 422:\s*/i, '')}`);
			}
			throw error;
		}
		return {
			commitSha: createdCommit.sha,
			files: writtenFiles,
		};
	}

	return {
		listWorkspaceFiles,
		readFile,
		writeFile,
		writeCommit,
		joinRoot(ref: GithubWorkspaceRef, relativePath: string): string {
			return joinWorkspacePath(ref.rootPath, relativePath);
		},
	};
}
