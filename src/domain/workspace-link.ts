import type { GithubWorkspaceRef, GitlabWorkspaceRef, WorkspaceSource } from '@/domain/workspace-model.ts';
import {
	DEFAULT_GITLAB_ORIGIN,
	DEFAULT_WORKSPACE_REF,
	normalizeGitlabOrigin,
	normalizeWorkspacePath,
} from '@/domain/workspace-model.ts';

export const MAX_RECENT_WORKSPACES = 8;

export type RemoteWorkspaceSource
	= | { kind: 'github'; github: GithubWorkspaceRef }
		| { kind: 'gitlab'; gitlab: GitlabWorkspaceRef };

export interface WorkspaceLink {
	source: RemoteWorkspaceSource;
	file?: string;
}

export interface RecentWorkspaceEntry {
	source: RemoteWorkspaceSource;
	title: string;
	openedAt: number;
}

/**
 * Parses a GitHub, GitLab, or studio share URL into a workspace link.
 */
export function parseWorkspaceInput(raw: string): WorkspaceLink | null {
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		return null;
	}
	const fromParams = parseQueryStringCandidate(trimmed);
	if (fromParams) {
		return fromParams;
	}
	try {
		const url = new URL(ensureHttpUrl(trimmed));
		return parseStudioLocation(url) ?? parseForgeRepoUrl(url);
	}
	catch {
		return null;
	}
}

/**
 * Reads a studio hash/search query into a workspace link. Tokens are ignored.
 */
export function parseWorkspaceSearchParams(params: URLSearchParams): WorkspaceLink | null {
	const forgeUrl = params.get('url')?.trim() ?? '';
	if (forgeUrl.length > 0) {
		return parseWorkspaceInput(forgeUrl);
	}
	const kind = params.get('w')?.trim();
	if (kind === 'github') {
		const owner = params.get('owner')?.trim() ?? '';
		const repo = params.get('repo')?.trim() ?? '';
		if (!owner || !repo) {
			return null;
		}
		return {
			source: {
				kind: 'github',
				github: {
					owner,
					repo,
					ref: params.get('ref')?.trim() || DEFAULT_WORKSPACE_REF,
					rootPath: normalizeWorkspacePath(params.get('root')?.trim() ?? ''),
				},
			},
			file: optionalFile(params.get('file')),
		};
	}
	if (kind === 'gitlab') {
		const projectPath = (params.get('project')?.trim() ?? '').replace(/^\/+|\/+$/g, '');
		if (projectPath.length === 0) {
			return null;
		}
		return {
			source: {
				kind: 'gitlab',
				gitlab: {
					origin: normalizeGitlabOrigin(params.get('origin')?.trim() || DEFAULT_GITLAB_ORIGIN),
					projectPath,
					ref: params.get('ref')?.trim() || DEFAULT_WORKSPACE_REF,
					rootPath: normalizeWorkspacePath(params.get('root')?.trim() ?? ''),
				},
			},
			file: optionalFile(params.get('file')),
		};
	}
	return null;
}

/**
 * Parses vue-router query values into a workspace link.
 */
export function parseWorkspaceQuery(query: Record<string, unknown>): WorkspaceLink | null {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) {
		if (key === 'token' || key === 'access_token') {
			continue;
		}
		const text = queryValueToString(value);
		if (text) {
			params.set(key, text);
		}
	}
	return parseWorkspaceSearchParams(params);
}

/**
 * Router query for the current workspace. A missing share link clears remote params.
 */
export function workspaceShareQuery(link: WorkspaceLink | null): Record<string, string> {
	if (!link) {
		return {};
	}
	return Object.fromEntries(toWorkspaceSearchParams(link).entries());
}

/**
 * Serializes a workspace link to short share-query params (never includes tokens).
 */
export function toWorkspaceSearchParams(link: WorkspaceLink): URLSearchParams {
	const params = new URLSearchParams();
	params.set('w', link.source.kind);
	if (link.source.kind === 'github') {
		params.set('owner', link.source.github.owner);
		params.set('repo', link.source.github.repo);
		params.set('ref', link.source.github.ref || DEFAULT_WORKSPACE_REF);
		if (link.source.github.rootPath) {
			params.set('root', link.source.github.rootPath);
		}
	}
	else {
		params.set('origin', normalizeGitlabOrigin(link.source.gitlab.origin));
		params.set('project', link.source.gitlab.projectPath);
		params.set('ref', link.source.gitlab.ref || DEFAULT_WORKSPACE_REF);
		if (link.source.gitlab.rootPath) {
			params.set('root', link.source.gitlab.rootPath);
		}
	}
	if (link.file) {
		params.set('file', normalizeWorkspacePath(link.file));
	}
	return params;
}

/**
 * Builds a hash studio URL a developer can send to reviewers and publishers.
 */
export function buildShareUrl(
	location: Pick<Location, 'origin' | 'pathname'>,
	link: WorkspaceLink,
): string {
	return `${location.origin}${location.pathname}#/?${toWorkspaceSearchParams(link).toString()}`;
}

/**
 * Stable identity for recent-workspace deduplication.
 */
export function workspaceSourceKey(source: RemoteWorkspaceSource): string {
	if (source.kind === 'github') {
		const github = source.github;
		return `github:${github.owner}/${github.repo}@${github.ref}:${github.rootPath}`;
	}
	const gitlab = source.gitlab;
	const host = new URL(normalizeGitlabOrigin(gitlab.origin)).host;
	return `gitlab:${host}/${gitlab.projectPath}@${gitlab.ref}:${gitlab.rootPath}`;
}

/**
 * Short label for a remote workspace (host/project@branch).
 */
export function describeWorkspaceSource(source: RemoteWorkspaceSource): string {
	if (source.kind === 'github') {
		const github = source.github;
		return `${github.owner}/${github.repo}@${github.ref}`;
	}
	const gitlab = source.gitlab;
	const host = new URL(normalizeGitlabOrigin(gitlab.origin)).host;
	return `${host}/${gitlab.projectPath}@${gitlab.ref}`;
}

/**
 * Returns a remote source when the workspace is connected to a forge.
 */
export function toRemoteWorkspaceSource(source: WorkspaceSource): RemoteWorkspaceSource | null {
	if (source.kind === 'github' || source.kind === 'gitlab') {
		return source;
	}
	return null;
}

/**
 * Inserts a recent workspace at the front, deduped, capped.
 */
export function upsertRecentWorkspaces(
	list: RecentWorkspaceEntry[],
	entry: RecentWorkspaceEntry,
	max = MAX_RECENT_WORKSPACES,
): RecentWorkspaceEntry[] {
	const key = workspaceSourceKey(entry.source);
	return [entry, ...list.filter((item) => workspaceSourceKey(item.source) !== key)].slice(0, max);
}

/**
 * Parses a stored recent-workspace list, dropping malformed rows.
 */
export function parseRecentWorkspaces(raw: string | null): RecentWorkspaceEntry[] {
	if (!raw) {
		return [];
	}
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) {
			return [];
		}
		const entries: RecentWorkspaceEntry[] = [];
		for (const item of parsed) {
			if (item === null || typeof item !== 'object') {
				continue;
			}
			const record = item as Record<string, unknown>;
			const source = parseRemoteWorkspaceSource(record.source);
			if (!source) {
				continue;
			}
			const title = typeof record.title === 'string' ? record.title.trim() : '';
			entries.push({
				source,
				title: title.length > 0 ? title : describeWorkspaceSource(source),
				openedAt: typeof record.openedAt === 'number' ? record.openedAt : 0,
			});
		}
		return entries;
	}
	catch {
		return [];
	}
}

/**
 * Parses a stored GitHub or GitLab workspace identity.
 */
export function parseRemoteWorkspaceSource(value: unknown): RemoteWorkspaceSource | null {
	if (value === null || typeof value !== 'object') {
		return null;
	}
	const record = value as Record<string, unknown>;
	if (record.kind === 'github' && record.github && typeof record.github === 'object') {
		const github = record.github as Record<string, unknown>;
		if (typeof github.owner !== 'string' || typeof github.repo !== 'string') {
			return null;
		}
		return {
			kind: 'github',
			github: {
				owner: github.owner,
				repo: github.repo,
				ref: typeof github.ref === 'string' && github.ref ? github.ref : DEFAULT_WORKSPACE_REF,
				rootPath: typeof github.rootPath === 'string' ? normalizeWorkspacePath(github.rootPath) : '',
			},
		};
	}
	if (record.kind === 'gitlab' && record.gitlab && typeof record.gitlab === 'object') {
		const gitlab = record.gitlab as Record<string, unknown>;
		if (typeof gitlab.projectPath !== 'string' || gitlab.projectPath.trim().length === 0) {
			return null;
		}
		return {
			kind: 'gitlab',
			gitlab: {
				origin: normalizeGitlabOrigin(typeof gitlab.origin === 'string' ? gitlab.origin : DEFAULT_GITLAB_ORIGIN),
				projectPath: gitlab.projectPath.replace(/^\/+|\/+$/g, ''),
				ref: typeof gitlab.ref === 'string' && gitlab.ref ? gitlab.ref : DEFAULT_WORKSPACE_REF,
				rootPath: typeof gitlab.rootPath === 'string' ? normalizeWorkspacePath(gitlab.rootPath) : '',
			},
		};
	}
	return null;
}

function parseQueryStringCandidate(raw: string): WorkspaceLink | null {
	if (/^https?:\/\//i.test(raw) || raw.includes('://')) {
		return null;
	}
	if (!raw.includes('w=') && !raw.includes('url=')) {
		return null;
	}
	const query = raw.replace(/^#\/?/, '').replace(/^\?/, '');
	return parseWorkspaceSearchParams(new URLSearchParams(query));
}

function parseStudioLocation(url: URL): WorkspaceLink | null {
	const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
	const hashQueryIndex = hash.indexOf('?');
	if (hashQueryIndex >= 0) {
		const parsed = parseWorkspaceSearchParams(new URLSearchParams(hash.slice(hashQueryIndex + 1)));
		if (parsed) {
			return parsed;
		}
	}
	if (url.search.length > 1) {
		return parseWorkspaceSearchParams(new URLSearchParams(url.search.slice(1)));
	}
	return null;
}

function parseForgeRepoUrl(url: URL): WorkspaceLink | null {
	const parts = url.pathname.split('/').filter(Boolean);
	if (parts.length < 2) {
		return null;
	}
	if (isGitlabUrl(url, parts)) {
		return parseGitlabRepoUrl(url, parts);
	}
	return parseGithubRepoUrl(parts);
}

function isGitlabUrl(url: URL, parts: string[]): boolean {
	const host = url.hostname.toLowerCase();
	if (host === 'github.com' || host.endsWith('.github.com') || host.startsWith('github.')) {
		return false;
	}
	if (host === 'gitlab.com' || host.includes('gitlab')) {
		return true;
	}
	return parts.includes('-');
}

function parseGithubRepoUrl(parts: string[]): WorkspaceLink | null {
	const owner = parts[0];
	const repo = parts[1]?.replace(/\.git$/i, '');
	if (!owner || !repo) {
		return null;
	}
	let ref = DEFAULT_WORKSPACE_REF;
	let rootPath = '';
	let file: string | undefined;
	const qualifier = parts[2];
	if (qualifier === 'tree' || qualifier === 'blob') {
		ref = decodeURIComponent(parts[3] ?? DEFAULT_WORKSPACE_REF);
		const rest = parts.slice(4).map((part) => decodeURIComponent(part));
		if (qualifier === 'blob') {
			const split = splitRootAndFile(rest.join('/'));
			rootPath = split.rootPath;
			file = split.file;
		}
		else {
			rootPath = normalizeWorkspacePath(rest.join('/'));
		}
	}
	return {
		source: {
			kind: 'github',
			github: { owner, repo, ref, rootPath },
		},
		file,
	};
}

function parseGitlabRepoUrl(url: URL, parts: string[]): WorkspaceLink | null {
	const dashIndex = parts.indexOf('-');
	const projectParts = dashIndex >= 0 ? parts.slice(0, dashIndex) : parts;
	const projectPath = projectParts.join('/').replace(/\.git$/i, '');
	if (projectPath.length === 0) {
		return null;
	}
	let ref = DEFAULT_WORKSPACE_REF;
	let rootPath = '';
	let file: string | undefined;
	if (dashIndex >= 0) {
		const qualifier = parts[dashIndex + 1];
		if (qualifier === 'tree' || qualifier === 'blob') {
			ref = decodeURIComponent(parts[dashIndex + 2] ?? DEFAULT_WORKSPACE_REF);
			const rest = parts.slice(dashIndex + 3).map((part) => decodeURIComponent(part));
			if (qualifier === 'blob') {
				const split = splitRootAndFile(rest.join('/'));
				rootPath = split.rootPath;
				file = split.file;
			}
			else {
				rootPath = normalizeWorkspacePath(rest.join('/'));
			}
		}
	}
	return {
		source: {
			kind: 'gitlab',
			gitlab: {
				origin: `${url.protocol}//${url.host}`,
				projectPath,
				ref,
				rootPath,
			},
		},
		file,
	};
}

function splitRootAndFile(fullPath: string): { rootPath: string; file: string | undefined } {
	const normalized = normalizeWorkspacePath(fullPath);
	if (!normalized) {
		return { rootPath: '', file: undefined };
	}
	if (normalized === 'workspace' || normalized.startsWith('workspace/')) {
		const file = normalized === 'workspace' ? undefined : normalized.slice('workspace/'.length);
		return { rootPath: 'workspace', file };
	}
	return { rootPath: '', file: normalized };
}

function optionalFile(value: string | null): string | undefined {
	if (!value) {
		return undefined;
	}
	const normalized = normalizeWorkspacePath(value);
	return normalized.length > 0 ? normalized : undefined;
}

function queryValueToString(value: unknown): string {
	if (Array.isArray(value)) {
		return typeof value[0] === 'string' ? value[0] : '';
	}
	return typeof value === 'string' ? value : '';
}

function ensureHttpUrl(raw: string): string {
	if (/^https?:\/\//i.test(raw)) {
		return raw;
	}
	if (raw.startsWith('//')) {
		return `https:${raw}`;
	}
	return `https://${raw}`;
}
