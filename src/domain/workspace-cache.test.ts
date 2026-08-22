import type { CachedWorkspace } from './workspace-cache.ts';
import { describe, expect, it } from 'vitest';
import {
	cachedWorkspaceSubtitle,
	describeCachedWorkspace,
	findCachedWorkspace,
	localSnapshotForRefresh,
	MAX_CACHED_WORKSPACES,
	mergeRemoteIntoLocal,
	parseWorkspaceCache,
	upsertCachedWorkspace,
	workspaceCacheKey,
	workspaceFileEditorKey,
} from './workspace-cache.ts';

const githubSource = {
	kind: 'github' as const,
	github: { owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' },
};

function snapshot(overrides: Partial<CachedWorkspace> = {}): CachedWorkspace {
	return {
		source: githubSource,
		title: 'Handbook',
		files: [{ path: 'docs/a.md', content: '# Local', sha: '1' }],
		dirtyPaths: ['docs/a.md'],
		activePath: 'docs/a.md',
		markdownDir: 'docs',
		rulesBlocksPath: 'typst/rules.blocks.json',
		rulesTypstPath: 'typst/rules.typ',
		entryMarkdown: 'docs/a.md',
		updatedAt: 1,
		...overrides,
	};
}

describe('workspace cache', () => {
	it('keys sample separately from remotes and describes labels', () => {
		expect(workspaceCacheKey({ kind: 'sample' })).toBe('sample');
		expect(workspaceCacheKey(githubSource)).toContain('github:acme/handbook');
		expect(describeCachedWorkspace(snapshot())).toBe('acme/handbook@main');
		expect(describeCachedWorkspace(snapshot({ source: { kind: 'sample' } }))).toBe('Bundled sample');
		expect(cachedWorkspaceSubtitle(snapshot())).toContain('unpublished');
	});

	it('remounts the markdown editor when the same path is opened in another workspace', () => {
		const path = 'docs/a.md';
		const otherGithub = {
			kind: 'github' as const,
			github: { owner: 'other', repo: 'handbook', ref: 'main', rootPath: 'workspace' },
		};
		expect(workspaceFileEditorKey(githubSource, path)).not.toBe(workspaceFileEditorKey(otherGithub, path));
		expect(workspaceFileEditorKey(githubSource, path)).toContain(path);
		expect(workspaceFileEditorKey({ kind: 'sample' }, path)).toBe(`sample:${path}`);
	});

	it('keeps dirty snapshots when evicting over the cap', () => {
		const dirty = snapshot({ updatedAt: 99 });
		const clean = Array.from({ length: MAX_CACHED_WORKSPACES }, (_, index) => snapshot({
			source: {
				kind: 'github',
				github: { owner: 'acme', repo: `clean-${index}`, ref: 'main', rootPath: '' },
			},
			title: `Clean ${index}`,
			dirtyPaths: [],
			updatedAt: index,
		}));
		const next = upsertCachedWorkspace(clean, dirty);
		expect(next).toHaveLength(MAX_CACHED_WORKSPACES);
		expect(next[0]?.title).toBe('Handbook');
		expect(findCachedWorkspace(next, githubSource)?.dirtyPaths).toEqual(['docs/a.md']);
	});

	it('prefers live unpublished files for the same workspace on refresh', () => {
		const opened = snapshot({ files: [{ path: 'docs/a.md', content: '# Opened', sha: '1' }] });
		const live = snapshot({ files: [{ path: 'docs/a.md', content: '# Live', sha: '1' }] });
		expect(localSnapshotForRefresh(githubSource, live, opened)?.files[0]?.content).toBe('# Live');
		expect(localSnapshotForRefresh({ kind: 'sample' }, live, opened)).toEqual(opened);
		expect(localSnapshotForRefresh(githubSource, null, opened)).toEqual(opened);
	});

	it('replays local edits onto a remote refresh and drops no-op dirty paths', () => {
		const merged = mergeRemoteIntoLocal(snapshot(), [
			{ path: 'docs/a.md', content: '# Remote', sha: '2' },
			{ path: 'docs/b.md', content: '# New', sha: '3' },
		]);
		expect(merged.files).toEqual([
			{ path: 'docs/a.md', content: '# Local', sha: '2' },
			{ path: 'docs/b.md', content: '# New', sha: '3' },
		]);
		expect(merged.dirtyPaths).toEqual(['docs/a.md']);
		expect(mergeRemoteIntoLocal(snapshot({
			files: [{ path: 'docs/a.md', content: '# Remote', sha: '1' }],
		}), [
			{ path: 'docs/a.md', content: '# Remote', sha: '2' },
		]).dirtyPaths).toEqual([]);
	});

	it('parses stored caches and skips bad rows', () => {
		expect(parseWorkspaceCache(null)).toEqual([]);
		expect(parseWorkspaceCache('{"files":[]}')).toEqual([]);
		const parsed = parseWorkspaceCache(JSON.stringify([
			snapshot({ source: { kind: 'sample' }, title: 'Demo' }),
			{ source: { kind: 'gitlab' }, files: [] },
		]));
		expect(parsed).toHaveLength(1);
		expect(parsed[0]?.source).toEqual({ kind: 'sample' });
		expect(parsed[0]?.title).toBe('Demo');
	});
});
