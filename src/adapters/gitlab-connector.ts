import type { GitlabCreateCommitBody } from './gitlab-api.ts';
import type {
	WorkspaceRemote,
	WorkspaceRemoteCommitInput,
	WorkspaceRemoteCommitResult,
} from './workspace-remote.ts';
import type { GitlabWorkspaceRef } from '@/domain/workspace-model.ts';
import { decodeUtf8Base64, encodeUtf8Base64 } from '@/adapters/utf8-base64.ts';
import {
	extractHttpStatus,
	messageForRemoteError,
} from '@/domain/remote-error.ts';
import { StudioError } from '@/domain/studio-error.ts';
import { normalizeWorkspacePath } from '@/domain/workspace-model.ts';
import {
	GITLAB_TREE_PER_PAGE,
	gitlabCommitActionsFor,
	hasAnotherGitlabTreePage,
	MAX_GITLAB_TREE_PAGES,
} from './gitlab-api.ts';

export type { GitlabCommitAction, GitlabCreateCommitBody } from './gitlab-api.ts';

export interface GitlabCommitFileBody {
	branch: string;
	content: string;
	commit_message: string;
	encoding: 'base64';
	last_commit_id?: string;
}

export interface GitlabConnectorService {
	ListTree: (
		projectId: string,
		ref: string,
		path?: string,
		recursive?: boolean,
		per_page?: number,
		page?: number,
	) => Promise<unknown>;
	GetFile: (projectId: string, filePath: string, ref: string) => Promise<unknown>;
	PutFile: (projectId: string, filePath: string, body: GitlabCommitFileBody) => Promise<unknown>;
	PostFile: (projectId: string, filePath: string, body: GitlabCommitFileBody) => Promise<unknown>;
	CreateCommit?: (projectId: string, body: GitlabCreateCommitBody) => Promise<unknown>;
}

export interface ConnectorTreeEntry {
	id?: string;
	sha?: string;
	path?: string;
	type?: string;
}

export interface ConnectorFilePayload {
	file_path?: string;
	encoding?: string;
	content?: string;
	last_commit_id?: string;
	blob_id?: string;
}

export interface ConnectorCommitPayload {
	id?: string;
}

/**
 * Returns true when a PAC-generated (or fake) client exposes GitLab tree/file ops.
 */
export function isGitlabConnectorService(value: unknown): value is GitlabConnectorService {
	if (!value || typeof value !== 'object') {
		return false;
	}
	const candidate = value as Record<string, unknown>;
	return typeof candidate.ListTree === 'function'
		&& typeof candidate.GetFile === 'function'
		&& typeof candidate.PutFile === 'function'
		&& typeof candidate.PostFile === 'function';
}

/**
 * Unwraps PAC `{ data: T }` envelopes or returns the payload as-is.
 */
export function unwrapConnectorPayload<T>(payload: unknown): T {
	if (payload && typeof payload === 'object' && 'data' in payload) {
		return (payload as { data: T }).data;
	}
	return payload as T;
}

function connectorErrorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error && error.message.trim()) {
		return error.message;
	}
	return fallback;
}

function throwConnectorFailure(error: unknown, fallback: string): never {
	const status = extractHttpStatus(error);
	if (status === 401 || status === 403 || status === 404 || status === 409 || status === 429) {
		throw new StudioError('gitlab-denied', messageForRemoteError(error, 'gitlab'), status);
	}
	throw new Error(connectorErrorMessage(error, fallback));
}

async function invokeConnector<T>(run: () => Promise<unknown>, fallback: string): Promise<T> {
	try {
		return unwrapConnectorPayload<T>(await run());
	}
	catch(error) {
		throwConnectorFailure(error, fallback);
	}
}

/**
 * Maps a generated GitLab connector client onto WorkspaceRemote.
 *
 * Paths stay unencoded: PAC `x-ms-url-encoding: single` encodes once.
 */
export function createGitlabConnectorRemote(
	client: GitlabConnectorService,
): WorkspaceRemote<GitlabWorkspaceRef> {
	const remote: WorkspaceRemote<GitlabWorkspaceRef> = {
		async listWorkspaceFiles(ref) {
			const prefix = normalizeWorkspacePath(ref.rootPath);
			const collected: Array<{ path: string; sha: string }> = [];
			let page = 1;
			let pagesFetched = 0;
			let pageItemCount = 0;
			do {
				if (pagesFetched >= MAX_GITLAB_TREE_PAGES) {
					throw new Error('GitLab tree listing exceeded the page limit; use a smaller workspace directory.');
				}
				pagesFetched += 1;
				const entries = await invokeConnector<ConnectorTreeEntry[]>(
					async() => client.ListTree(
						ref.projectPath,
						ref.ref,
						prefix.length > 0 ? prefix : undefined,
						true,
						GITLAB_TREE_PER_PAGE,
						page,
					),
					'GitLab connector ListTree failed',
				);
				if (!Array.isArray(entries)) {
					throw new TypeError('GitLab connector ListTree returned an unexpected payload');
				}
				pageItemCount = entries.length;
				for (const entry of entries) {
					const path = typeof entry.path === 'string' ? entry.path : '';
					const sha = typeof entry.sha === 'string'
						? entry.sha
						: typeof entry.id === 'string' ? entry.id : '';
					if (entry.type !== 'blob' || path.length === 0 || sha.length === 0) {
						continue;
					}
					if (prefix.length > 0 && path !== prefix && !path.startsWith(`${prefix}/`)) {
						continue;
					}
					collected.push({ path, sha });
				}
				page += 1;
			} while (hasAnotherGitlabTreePage(pageItemCount, GITLAB_TREE_PER_PAGE));
			return collected;
		},

		async readFile(ref, path) {
			const file = await invokeConnector<ConnectorFilePayload>(
				async() => client.GetFile(ref.projectPath, path, ref.ref),
				`GitLab connector GetFile failed for ${path}`,
			);
			if (file.encoding !== 'base64' || typeof file.content !== 'string') {
				throw new Error(`GitLab file "${path}" is not a readable text blob.`);
			}
			return {
				path: file.file_path ?? path,
				sha: file.last_commit_id ?? file.blob_id ?? '',
				content: decodeUtf8Base64(file.content),
			};
		},

		async writeFile(ref, input) {
			const body: GitlabCommitFileBody = {
				branch: input.branch,
				content: encodeUtf8Base64(input.content),
				commit_message: input.message,
				encoding: 'base64',
				...(input.sha ? { last_commit_id: input.sha } : {}),
			};
			const write = input.sha
				? async() => client.PutFile(ref.projectPath, input.path, body)
				: async() => client.PostFile(ref.projectPath, input.path, body);
			await invokeConnector(write, `GitLab connector write failed for ${input.path}`);
			const latest = await invokeConnector<ConnectorFilePayload>(
				async() => client.GetFile(ref.projectPath, input.path, ref.ref),
				`GitLab connector GetFile failed after writing ${input.path}`,
			);
			return {
				path: latest.file_path ?? input.path,
				sha: latest.last_commit_id ?? latest.blob_id ?? '',
			};
		},
	};

	if (typeof client.CreateCommit === 'function') {
		const createCommit = client.CreateCommit;
		remote.writeCommit = async(
			ref,
			input: WorkspaceRemoteCommitInput,
		): Promise<WorkspaceRemoteCommitResult> => {
			const payload = await invokeConnector<ConnectorCommitPayload>(
				async() => createCommit(ref.projectPath, {
					branch: input.branch,
					commit_message: input.message,
					actions: gitlabCommitActionsFor(input.files),
				}),
				'GitLab connector CreateCommit failed',
			);
			if (typeof payload.id !== 'string' || payload.id.length === 0) {
				throw new Error('GitLab commit did not return an id.');
			}
			const commitSha = payload.id;
			return {
				commitSha,
				files: input.files.map((file) => ({
					path: normalizeWorkspacePath(file.path),
					sha: commitSha,
				})),
			};
		};
	}

	return remote;
}
