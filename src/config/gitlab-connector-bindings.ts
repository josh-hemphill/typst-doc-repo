import type { GitlabConnectorService } from '@/adapters/gitlab-connector.ts';
import { isGitlabConnectorService } from '@/adapters/gitlab-connector.ts';
import { gitlabOriginHost } from '@/domain/workspace-model.ts';
import { GitlabRepositoryService } from '@/generated/services/GitlabRepositoryService.ts';

export interface GitlabConnectorBinding {
	originHost: string;
	client: GitlabConnectorService;
}

/**
 * Extra `{ originHost, client }` rows after PAC generates additional clients.
 *
 * One generated client = one Power Platform connection = one GitLab origin.
 * Do not bind the same client to every host.
 */
export const extraGitlabConnectorBindings: GitlabConnectorBinding[] = [];

/**
 * Binds a generated GitLab service to VITE_GITLAB_CONNECTOR_HOST when both exist.
 */
export function bindingsFromGenerated(
	service: unknown,
	envHost: string | undefined,
): GitlabConnectorBinding[] {
	if (typeof envHost !== 'string' || envHost.trim().length === 0) {
		return [];
	}
	if (!isGitlabConnectorService(service)) {
		return [];
	}
	return [{
		originHost: gitlabOriginHost(envHost.trim()),
		client: service,
	}];
}

/**
 * Map origin hostnames to generated connector clients.
 *
 * After adding a GitLab data source with PAC, set `VITE_GITLAB_CONNECTOR_HOST`
 * for a single instance, or append `{ originHost, client }` to
 * `extraGitlabConnectorBindings` for additional origins.
 */
export function resolveGitlabConnectorBindings(): GitlabConnectorBinding[] {
	return [
		...bindingsFromGenerated(
			GitlabRepositoryService,
			import.meta.env.VITE_GITLAB_CONNECTOR_HOST,
		),
		...extraGitlabConnectorBindings,
	];
}

/**
 * Finds the connection whose hostname matches a workspace origin.
 */
export function findGitlabConnectorBinding(
	bindings: readonly GitlabConnectorBinding[],
	origin: string,
): GitlabConnectorBinding | undefined {
	const host = gitlabOriginHost(origin);
	return bindings.find((binding) => binding.originHost === host);
}
