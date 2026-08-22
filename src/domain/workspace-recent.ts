import type { CachedWorkspace } from '@/domain/workspace-cache.ts';
import type { RemoteWorkspaceSource, WorkspaceLink } from '@/domain/workspace-link.ts';
import { cachedWorkspaceSubtitle, workspaceCacheKey } from '@/domain/workspace-cache.ts';
import { describeWorkspaceSource, workspaceSourceKey } from '@/domain/workspace-link.ts';
import { DEFAULT_WORKSPACE_REF, normalizeGitlabOrigin } from '@/domain/workspace-model.ts';

export const DEFAULT_DATAVERSE_PREFIX = 'tds';
export const DEFAULT_OPTION_VALUE_PREFIX = 72_710;

export interface WorkspaceRecentRecord {
	id?: string;
	title: string;
	source: RemoteWorkspaceSource;
	lastFilePath?: string;
	lastOpenedAt: number;
}

export interface WorkspaceMenuEntry {
	key: string;
	title: string;
	subtitle: string;
	kind: 'sample' | 'github' | 'gitlab';
	source: CachedWorkspace['source'];
	lastFilePath?: string;
	dirtyCount: number;
}

/**
 * Builds Dataverse choice values for workspace provider (github=0, gitlab=1).
 */
export function workspaceProviderChoiceValue(
	provider: 'github' | 'gitlab',
	optionValuePrefix = DEFAULT_OPTION_VALUE_PREFIX,
): number {
	const base = optionValuePrefix * 10_000;
	return provider === 'github' ? base : base + 1;
}

/**
 * Reads a provider choice value back to github/gitlab.
 */
export function workspaceProviderFromChoiceValue(
	value: number,
	optionValuePrefix = DEFAULT_OPTION_VALUE_PREFIX,
): 'github' | 'gitlab' | null {
	const github = workspaceProviderChoiceValue('github', optionValuePrefix);
	const gitlab = workspaceProviderChoiceValue('gitlab', optionValuePrefix);
	if (value === github) {
		return 'github';
	}
	if (value === gitlab) {
		return 'gitlab';
	}
	return null;
}

/**
 * Builds a recent record from an open remote workspace.
 */
export function workspaceRecentFromSource(input: {
	source: RemoteWorkspaceSource;
	title: string;
	lastFilePath?: string | null;
	lastOpenedAt?: number;
	id?: string;
}): WorkspaceRecentRecord {
	const lastFilePath = input.lastFilePath?.trim();
	return {
		id: input.id,
		title: input.title.trim() || describeWorkspaceSource(input.source),
		source: input.source,
		lastFilePath: lastFilePath && lastFilePath.length > 0 ? lastFilePath : undefined,
		lastOpenedAt: input.lastOpenedAt ?? Date.now(),
	};
}

/**
 * Maps a recent row's forge fields onto a remote workspace source.
 */
export function workspaceSourceFromRecentFields(input: {
	provider: 'github' | 'gitlab';
	origin?: string;
	projectPath: string;
	branch: string;
	rootPath: string;
}): RemoteWorkspaceSource | null {
	const projectPath = input.projectPath.replace(/^\/+|\/+$/g, '').trim();
	const branch = input.branch.trim() || DEFAULT_WORKSPACE_REF;
	const rootPath = input.rootPath.trim();
	if (projectPath.length === 0) {
		return null;
	}
	if (input.provider === 'gitlab') {
		return {
			kind: 'gitlab',
			gitlab: {
				origin: normalizeGitlabOrigin(input.origin ?? ''),
				projectPath,
				ref: branch,
				rootPath,
			},
		};
	}
	const [owner, repo] = projectPath.split('/');
	if (!owner || !repo || projectPath.split('/').length !== 2) {
		return null;
	}
	return {
		kind: 'github',
		github: {
			owner,
			repo,
			ref: branch,
			rootPath,
		},
	};
}

/**
 * Flattens a remote source into Dataverse columns (unprefixed names).
 */
export function recentFieldsFromSource(source: RemoteWorkspaceSource): {
	sourceKey: string;
	provider: 'github' | 'gitlab';
	origin: string;
	projectPath: string;
	branch: string;
	rootPath: string;
} {
	if (source.kind === 'gitlab') {
		return {
			sourceKey: workspaceSourceKey(source),
			provider: 'gitlab',
			origin: normalizeGitlabOrigin(source.gitlab.origin),
			projectPath: source.gitlab.projectPath,
			branch: source.gitlab.ref,
			rootPath: source.gitlab.rootPath,
		};
	}
	return {
		sourceKey: workspaceSourceKey(source),
		provider: 'github',
		origin: '',
		projectPath: `${source.github.owner}/${source.github.repo}`,
		branch: source.github.ref,
		rootPath: source.github.rootPath,
	};
}

export type WorkspaceBootChoice
	= | { kind: 'link'; link: WorkspaceLink }
		| { kind: 'recent'; recent: WorkspaceRecentRecord }
		| { kind: 'cached'; cached: CachedWorkspace }
		| { kind: 'sample' }
		| { kind: 'connect' };

/**
 * Resolves publisher prefix and choice-value prefix from Vite env.
 */
export function resolveDataverseNaming(env: {
	VITE_DATAVERSE_PREFIX?: string;
	VITE_DATAVERSE_OPTION_VALUE_PREFIX?: string;
} = {}): { prefix: string; optionValuePrefix: number } {
	const prefix = env.VITE_DATAVERSE_PREFIX?.trim().toLowerCase() || DEFAULT_DATAVERSE_PREFIX;
	const raw = env.VITE_DATAVERSE_OPTION_VALUE_PREFIX?.trim();
	const parsed = raw ? Number(raw) : Number.NaN;
	return {
		prefix,
		optionValuePrefix: Number.isFinite(parsed) ? parsed : DEFAULT_OPTION_VALUE_PREFIX,
	};
}

/**
 * Picks the first workspace to open: hash query, then Dataverse/cache, then sample or connect.
 */
export function chooseWorkspaceBoot(input: {
	hosted: boolean;
	link: WorkspaceLink | null;
	recents: WorkspaceRecentRecord[];
	cached: CachedWorkspace[];
}): WorkspaceBootChoice {
	if (input.link) {
		return { kind: 'link', link: input.link };
	}
	if (input.hosted) {
		const recent = input.recents[0];
		if (recent) {
			return { kind: 'recent', recent };
		}
		return { kind: 'connect' };
	}
	const cached = input.cached[0];
	if (cached) {
		return { kind: 'cached', cached };
	}
	return { kind: 'sample' };
}

/**
 * Prefers this browser’s last open file over a Dataverse recent path.
 */
export function preferredRecentFile(input: {
	cached?: CachedWorkspace;
	fallback?: string;
}): string | undefined {
	const local = input.cached?.activePath?.trim();
	if (local) {
		return local;
	}
	const fallback = input.fallback?.trim();
	return fallback && fallback.length > 0 ? fallback : undefined;
}
export function buildWorkspaceMenu(input: {
	hosted: boolean;
	recents: WorkspaceRecentRecord[];
	cached: CachedWorkspace[];
}): WorkspaceMenuEntry[] {
	if (input.hosted) {
		return input.recents.map((recent) => {
			const key = workspaceSourceKey(recent.source);
			const cached = input.cached.find((entry) => workspaceCacheKey(entry.source) === key);
			const dirtyCount = cached?.dirtyPaths.length ?? 0;
			return {
				key,
				title: recent.title,
				subtitle: dirtyCount > 0
					? cachedWorkspaceSubtitle({ ...cached!, dirtyPaths: cached!.dirtyPaths })
					: describeWorkspaceSource(recent.source),
				kind: recent.source.kind,
				source: recent.source,
				lastFilePath: preferredRecentFile({
					cached,
					fallback: recent.lastFilePath,
				}),
				dirtyCount,
			};
		});
	}
	return input.cached.map((entry) => ({
		key: workspaceCacheKey(entry.source),
		title: entry.title,
		subtitle: cachedWorkspaceSubtitle(entry),
		kind: entry.source.kind,
		source: entry.source,
		lastFilePath: entry.activePath ?? undefined,
		dirtyCount: entry.dirtyPaths.length,
	}));
}
