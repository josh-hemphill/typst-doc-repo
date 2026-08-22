import type { WorkspaceRemote } from './workspace-remote.ts';
import type { GitlabWorkspaceRef, LoadedWorkspace } from '@/domain/workspace-model.ts';
import { createGitlabApi } from '@/adapters/gitlab-api.ts';
import { loadWorkspaceFromRemote } from '@/adapters/workspace-remote.ts';

export interface LoadGitlabWorkspaceInput {
	gitlab: GitlabWorkspaceRef;
	remote?: WorkspaceRemote<GitlabWorkspaceRef>;
	token?: string;
	fetchImpl?: typeof fetch;
	baseUrl?: string;
}

/**
 * Loads workspace.json and text files from a GitLab project directory.
 */
export async function loadGitlabWorkspace(input: LoadGitlabWorkspaceInput): Promise<LoadedWorkspace> {
	const remote = input.remote ?? createGitlabApi({
		token: input.token,
		fetchImpl: input.fetchImpl,
		baseUrl: input.baseUrl,
	});
	return loadWorkspaceFromRemote({
		remote,
		ref: input.gitlab,
		rootPath: input.gitlab.rootPath,
		toSource: (gitlab) => ({ kind: 'gitlab', gitlab }),
	});
}
