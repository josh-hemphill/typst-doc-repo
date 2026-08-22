import type { GitlabConnectorBinding } from '@/config/gitlab-connector-bindings.ts';
import type { GithubWorkspaceRef, GitlabWorkspaceRef } from '@/domain/workspace-model.ts';
import type { WorkspaceRemote } from './workspace-remote.ts';
import { createGithubApi } from './github-api.ts';
import { createGitlabApi } from './gitlab-api.ts';
import { createGitlabConnectorRemote } from './gitlab-connector.ts';
import { findGitlabConnectorBinding } from '@/config/gitlab-connector-bindings.ts';
import {
	GITHUB_HOSTED_MESSAGE,
	StudioError,
	connectorMissingMessage,
} from '@/domain/studio-error.ts';
import { gitlabOriginHost } from '@/domain/workspace-model.ts';

export interface GitlabRemoteFactoryOptions {
	hosted: boolean;
	bindings?: readonly GitlabConnectorBinding[];
	token?: string;
	baseUrl?: string;
	fetchImpl?: typeof fetch;
}

export interface GithubRemoteFactoryOptions {
	hosted: boolean;
	token?: string;
	baseUrl?: string;
	fetchImpl?: typeof fetch;
}

/**
 * Picks the GitLab connector (hosted) or browser fetch adapter (standalone).
 */
export function createGitlabWorkspaceRemote(
	origin: string,
	options: GitlabRemoteFactoryOptions,
): WorkspaceRemote<GitlabWorkspaceRef> {
	if (options.hosted) {
		const binding = findGitlabConnectorBinding(options.bindings ?? [], origin);
		if (!binding) {
			throw new StudioError(
				'connector-missing',
				connectorMissingMessage(gitlabOriginHost(origin)),
			);
		}
		return createGitlabConnectorRemote(binding.client);
	}
	return createGitlabApi({
		token: options.token,
		baseUrl: options.baseUrl,
		fetchImpl: options.fetchImpl,
	});
}

/**
 * Picks the GitHub fetch adapter in standalone mode; hosted GitHub is out of v1.
 */
export function createGithubWorkspaceRemote(
	options: GithubRemoteFactoryOptions,
): WorkspaceRemote<GithubWorkspaceRef> {
	if (options.hosted) {
		throw new StudioError('github-hosted', GITHUB_HOSTED_MESSAGE);
	}
	return createGithubApi({
		token: options.token,
		baseUrl: options.baseUrl,
		fetchImpl: options.fetchImpl,
	});
}
