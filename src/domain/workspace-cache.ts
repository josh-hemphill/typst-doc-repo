import type { WorkspaceFile, WorkspaceSource } from '@/domain/workspace-model.ts';
import { describeWorkspaceSource, parseRemoteWorkspaceSource, workspaceSourceKey } from '@/domain/workspace-link.ts';

export const MAX_CACHED_WORKSPACES = 16;

export interface CachedWorkspaceFile {
	path: string;
	content: string;
	sha?: string;
}

export interface CachedWorkspace {
	source: WorkspaceSource;
	title: string;
	files: CachedWorkspaceFile[];
	dirtyPaths: string[];
	activePath: string | null;
	markdownDir: string;
	rulesBlocksPath: string;
	rulesTypstPath: string;
	entryMarkdown: string;
	updatedAt: number;
}

/**
 * Stable cache key for a sample or remote workspace.
 */
export function workspaceCacheKey(source: WorkspaceSource): string {
	if (source.kind === 'sample') {
		return 'sample';
	}
	return workspaceSourceKey(source);
}

/**
 * Vue instance key so the same relative path in another workspace remounts the editor.
 */
export function workspaceFileEditorKey(source: WorkspaceSource, path: string | null): string {
	return `${workspaceCacheKey(source)}:${path ?? ''}`;
}

/**
 * Human-readable label for a cached workspace.
 */
export function describeCachedWorkspace(entry: CachedWorkspace): string {
	if (entry.source.kind === 'sample') {
		return 'Bundled sample';
	}
	return describeWorkspaceSource(entry.source);
}

/**
 * Label plus unpublished-edit count for the workspace switcher.
 */
export function cachedWorkspaceSubtitle(entry: CachedWorkspace): string {
	const label = describeCachedWorkspace(entry);
	if (entry.dirtyPaths.length === 0) {
		return label;
	}
	const count = entry.dirtyPaths.length;
	return `${label} · ${count} unpublished change${count === 1 ? '' : 's'}`;
}

/**
 * Inserts a snapshot at the front and evicts older clean copies first.
 */
export function upsertCachedWorkspace(
	list: CachedWorkspace[],
	entry: CachedWorkspace,
	max = MAX_CACHED_WORKSPACES,
): CachedWorkspace[] {
	const key = workspaceCacheKey(entry.source);
	const next = [entry, ...list.filter((item) => workspaceCacheKey(item.source) !== key)];
	while (next.length > max) {
		let dropIndex = -1;
		for (let index = next.length - 1; index > 0; index -= 1) {
			if (next[index]?.dirtyPaths.length === 0) {
				dropIndex = index;
				break;
			}
		}
		if (dropIndex >= 0) {
			next.splice(dropIndex, 1);
			continue;
		}
		next.pop();
	}
	return next;
}

/**
 * Finds a cached snapshot for a workspace identity.
 */
export function findCachedWorkspace(
	list: CachedWorkspace[],
	source: WorkspaceSource,
): CachedWorkspace | undefined {
	const key = workspaceCacheKey(source);
	return list.find((item) => workspaceCacheKey(item.source) === key);
}

/**
 * Prefers live unpublished files for the same workspace when a remote refresh finishes.
 */
export function localSnapshotForRefresh(
	requested: WorkspaceSource,
	live: CachedWorkspace | null,
	opened: CachedWorkspace | undefined,
): CachedWorkspace | undefined {
	if (live && workspaceCacheKey(live.source) === workspaceCacheKey(requested)) {
		return live;
	}
	return opened;
}

/**
 * Replays unpublished local edits onto a freshly loaded remote snapshot.
 */
export function mergeRemoteIntoLocal(
	local: CachedWorkspace,
	remoteFiles: WorkspaceFile[],
): { files: WorkspaceFile[]; dirtyPaths: string[] } {
	const remoteByPath = new Map(remoteFiles.map((file) => [file.path, file]));
	const localByPath = new Map(local.files.map((file) => [file.path, file]));
	const dirty = new Set(local.dirtyPaths);
	const paths = new Set<string>([...remoteByPath.keys()]);
	for (const path of dirty) {
		if (localByPath.has(path)) {
			paths.add(path);
		}
	}
	const files: WorkspaceFile[] = [];
	const dirtyPaths: string[] = [];
	for (const path of [...paths].sort((left, right) => left.localeCompare(right))) {
		const remote = remoteByPath.get(path);
		const localFile = localByPath.get(path);
		if (dirty.has(path) && localFile) {
			files.push({
				path,
				content: localFile.content,
				sha: remote?.sha ?? localFile.sha,
			});
			if (!remote || remote.content !== localFile.content) {
				dirtyPaths.push(path);
			}
			continue;
		}
		if (remote) {
			files.push(remote);
		}
	}
	return { files, dirtyPaths };
}

/**
 * Parses a stored workspace cache, dropping malformed rows.
 */
export function parseWorkspaceCache(raw: string | null): CachedWorkspace[] {
	if (!raw) {
		return [];
	}
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) {
			return [];
		}
		const entries: CachedWorkspace[] = [];
		for (const item of parsed) {
			const entry = parseCachedWorkspace(item);
			if (entry) {
				entries.push(entry);
			}
		}
		return entries;
	}
	catch {
		return [];
	}
}

function parseCachedWorkspace(value: unknown): CachedWorkspace | null {
	if (value === null || typeof value !== 'object') {
		return null;
	}
	const record = value as Record<string, unknown>;
	const source = parseCachedSource(record.source);
	if (!source || !Array.isArray(record.files)) {
		return null;
	}
	const files: CachedWorkspaceFile[] = [];
	for (const file of record.files) {
		if (file === null || typeof file !== 'object') {
			continue;
		}
		const row = file as Record<string, unknown>;
		if (typeof row.path !== 'string' || typeof row.content !== 'string') {
			continue;
		}
		files.push({
			path: row.path,
			content: row.content,
			sha: typeof row.sha === 'string' ? row.sha : undefined,
		});
	}
	const dirtyPaths = Array.isArray(record.dirtyPaths)
		? record.dirtyPaths.filter((path): path is string => typeof path === 'string')
		: [];
	const fallbackTitle = source.kind === 'sample' ? 'Bundled sample' : describeWorkspaceSource(source);
	const title = typeof record.title === 'string' && record.title.trim() ? record.title.trim() : fallbackTitle;
	return {
		source,
		title,
		files,
		dirtyPaths,
		activePath: typeof record.activePath === 'string' ? record.activePath : null,
		markdownDir: typeof record.markdownDir === 'string' ? record.markdownDir : 'docs',
		rulesBlocksPath: typeof record.rulesBlocksPath === 'string' ? record.rulesBlocksPath : 'typst/rules.blocks.json',
		rulesTypstPath: typeof record.rulesTypstPath === 'string' ? record.rulesTypstPath : 'typst/rules.typ',
		entryMarkdown: typeof record.entryMarkdown === 'string' ? record.entryMarkdown : 'docs/getting-started.md',
		updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
	};
}

function parseCachedSource(value: unknown): WorkspaceSource | null {
	if (value === null || typeof value !== 'object') {
		return null;
	}
	const record = value as Record<string, unknown>;
	if (record.kind === 'sample') {
		return { kind: 'sample' };
	}
	return parseRemoteWorkspaceSource(value);
}
