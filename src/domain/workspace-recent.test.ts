import type { CachedWorkspace } from './workspace-cache.ts';
import { describe, expect, it } from 'vitest';
import {
	buildWorkspaceMenu,
	chooseWorkspaceBoot,
	preferredRecentFile,
	recentFieldsFromSource,
	resolveDataverseNaming,
	workspaceProviderChoiceValue,
	workspaceProviderFromChoiceValue,
	workspaceRecentFromSource,
	workspaceSourceFromRecentFields,
} from './workspace-recent.ts';

const gitlab = {
	kind: 'gitlab' as const,
	gitlab: {
		origin: 'https://gitlab.example.com',
		projectPath: 'pub/handbook',
		ref: 'docs-review',
		rootPath: 'workspace',
	},
};

const github = {
	kind: 'github' as const,
	github: {
		owner: 'acme',
		repo: 'handbook',
		ref: 'main',
		rootPath: 'workspace',
	},
};

describe('workspace recents', () => {
	it('round-trips GitLab and GitHub sources through Dataverse fields', () => {
		expect(recentFieldsFromSource(gitlab)).toEqual({
			sourceKey: 'gitlab:gitlab.example.com/pub/handbook@docs-review:workspace',
			provider: 'gitlab',
			origin: 'https://gitlab.example.com',
			projectPath: 'pub/handbook',
			branch: 'docs-review',
			rootPath: 'workspace',
		});
		expect(workspaceSourceFromRecentFields(recentFieldsFromSource(gitlab))).toEqual(gitlab);
		expect(workspaceSourceFromRecentFields(recentFieldsFromSource(github))).toEqual(github);
		expect(workspaceProviderFromChoiceValue(workspaceProviderChoiceValue('gitlab'))).toBe('gitlab');
	});

	it('lists Dataverse recents when hosted and overlays local dirty counts', () => {
		const cached: CachedWorkspace[] = [{
			source: gitlab,
			title: 'Old title',
			files: [],
			dirtyPaths: ['docs/a.md'],
			activePath: 'docs/a.md',
			markdownDir: 'docs',
			rulesBlocksPath: 'typst/rules.blocks.json',
			rulesTypstPath: 'typst/rules.typ',
			entryMarkdown: 'docs/a.md',
			updatedAt: 1,
		}];
		const recents = [workspaceRecentFromSource({
			source: gitlab,
			title: 'Handbook',
			lastFilePath: 'docs/a.md',
		})];
		const hosted = buildWorkspaceMenu({ hosted: true, recents, cached });
		expect(hosted).toHaveLength(1);
		expect(hosted[0]?.title).toBe('Handbook');
		expect(hosted[0]?.dirtyCount).toBe(1);
		expect(hosted[0]?.lastFilePath).toBe('docs/a.md');
		expect(hosted[0]?.subtitle).toContain('unpublished');
		const standalone = buildWorkspaceMenu({ hosted: false, recents, cached });
		expect(standalone[0]?.title).toBe('Old title');
	});

	it('prefers a hash-query link, then hosted recents, then local cache or sample', () => {
		const cached: CachedWorkspace[] = [{
			source: gitlab,
			title: 'Local',
			files: [],
			dirtyPaths: [],
			activePath: null,
			markdownDir: 'docs',
			rulesBlocksPath: 'typst/rules.blocks.json',
			rulesTypstPath: 'typst/rules.typ',
			entryMarkdown: 'docs/a.md',
			updatedAt: 1,
		}];
		const recents = [workspaceRecentFromSource({ source: gitlab, title: 'Cloud' })];
		const link = { source: github };
		expect(chooseWorkspaceBoot({ hosted: true, link, recents, cached }).kind).toBe('link');
		expect(chooseWorkspaceBoot({ hosted: true, link: null, recents, cached })).toEqual({
			kind: 'recent',
			recent: recents[0],
		});
		expect(chooseWorkspaceBoot({ hosted: true, link: null, recents: [], cached }).kind).toBe('connect');
		expect(chooseWorkspaceBoot({ hosted: false, link: null, recents, cached })).toEqual({
			kind: 'cached',
			cached: cached[0],
		});
		expect(chooseWorkspaceBoot({ hosted: false, link: null, recents: [], cached: [] }).kind).toBe('sample');
	});

	it('reads Dataverse naming from Vite env with defaults', () => {
		expect(resolveDataverseNaming()).toEqual({
			prefix: 'tds',
			optionValuePrefix: 72_710,
		});
		expect(resolveDataverseNaming({
			VITE_DATAVERSE_PREFIX: 'ABC',
			VITE_DATAVERSE_OPTION_VALUE_PREFIX: '11111',
		})).toEqual({
			prefix: 'abc',
			optionValuePrefix: 11_111,
		});
	});

	it('prefers the local cache file over a Dataverse last-file path', () => {
		expect(preferredRecentFile({
			cached: {
				source: gitlab,
				title: 'Handbook',
				files: [],
				dirtyPaths: ['typst/rules.blocks.json'],
				activePath: 'typst/rules.blocks.json',
				markdownDir: 'docs',
				rulesBlocksPath: 'typst/rules.blocks.json',
				rulesTypstPath: 'typst/rules.typ',
				entryMarkdown: 'docs/a.md',
				updatedAt: 1,
			},
			fallback: 'docs/a.md',
		})).toBe('typst/rules.blocks.json');
		expect(preferredRecentFile({ fallback: 'docs/a.md' })).toBe('docs/a.md');
		expect(preferredRecentFile({})).toBeUndefined();
		const hosted = buildWorkspaceMenu({
			hosted: true,
			recents: [workspaceRecentFromSource({
				source: gitlab,
				title: 'Handbook',
				lastFilePath: 'docs/stale.md',
			})],
			cached: [{
				source: gitlab,
				title: 'Local',
				files: [],
				dirtyPaths: [],
				activePath: 'typst/rules.blocks.json',
				markdownDir: 'docs',
				rulesBlocksPath: 'typst/rules.blocks.json',
				rulesTypstPath: 'typst/rules.typ',
				entryMarkdown: 'docs/a.md',
				updatedAt: 1,
			}],
		});
		expect(hosted[0]?.lastFilePath).toBe('typst/rules.blocks.json');
	});
});
