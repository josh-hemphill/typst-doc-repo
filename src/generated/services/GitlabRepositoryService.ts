/**
 * Placeholder until `pac code add-data-source` (or `pa app add data-source`)
 * generates a typed client for the GitLab custom connector.
 *
 * After PAC writes this file, keep the export named `GitlabRepositoryService`.
 * Then register it in `src/config/gitlab-connector-bindings.ts` against the
 * origin hostname that connection is authorized for.
 *
 * One generated client = one Power Platform connection = one GitLab origin.
 * Do not bind the same client to every host.
 */
export const GitlabRepositoryService: unknown = null;
