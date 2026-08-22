import type { WorkspaceRemote } from './workspace-remote.ts';
import type { GithubWorkspaceRef, LoadedWorkspace } from '@/domain/workspace-model.ts';
import { createGithubApi } from '@/adapters/github-api.ts';
import { loadWorkspaceFromRemote } from '@/adapters/workspace-remote.ts';

export interface LoadGithubWorkspaceInput {
	github: GithubWorkspaceRef;
	remote?: WorkspaceRemote<GithubWorkspaceRef>;
	token?: string;
	fetchImpl?: typeof fetch;
	baseUrl?: string;
}

/**
 * Loads workspace.json and text files from a GitHub repository directory.
 */
export async function loadGithubWorkspace(input: LoadGithubWorkspaceInput): Promise<LoadedWorkspace> {
	const remote = input.remote ?? createGithubApi({
		token: input.token,
		fetchImpl: input.fetchImpl,
		baseUrl: input.baseUrl,
	});
	return loadWorkspaceFromRemote({
		remote,
		ref: input.github,
		rootPath: input.github.rootPath,
		toSource: (github) => ({ kind: 'github', github }),
	});
}
