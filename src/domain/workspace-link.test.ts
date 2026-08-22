import { describe, expect, it } from 'vitest';
import {
	buildShareUrl,
	describeWorkspaceSource,
	MAX_RECENT_WORKSPACES,
	parseRecentWorkspaces,
	parseWorkspaceInput,
	parseWorkspaceQuery,
	toRemoteWorkspaceSource,
	toWorkspaceSearchParams,
	upsertRecentWorkspaces,
	workspaceShareQuery,
	workspaceSourceKey,
} from './workspace-link.ts';

const githubHandbook = {
	kind: 'github' as const,
	github: {
		owner: 'acme',
		repo: 'handbook',
		ref: 'docs-review',
		rootPath: 'workspace',
	},
};

describe('parseWorkspaceInput', () => {
	it('parses GitHub owner/repo, tree, and blob URLs', () => {
		expect(parseWorkspaceInput('https://github.com/acme/handbook')).toEqual({
			source: {
				kind: 'github',
				github: { owner: 'acme', repo: 'handbook', ref: 'main', rootPath: '' },
			},
			file: undefined,
		});
		expect(parseWorkspaceInput('github.com/acme/handbook.git/tree/docs-review/workspace')).toEqual({
			source: githubHandbook,
			file: undefined,
		});
		expect(parseWorkspaceInput('https://github.com/acme/handbook/blob/main/workspace/docs/intro.md')).toEqual({
			source: {
				kind: 'github',
				github: { owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' },
			},
			file: 'docs/intro.md',
		});
	});

	it('parses GitLab.com, subgroups, and self-hosted tree URLs', () => {
		expect(parseWorkspaceInput('https://gitlab.com/acme/docs')).toEqual({
			source: {
				kind: 'gitlab',
				gitlab: {
					origin: 'https://gitlab.com',
					projectPath: 'acme/docs',
					ref: 'main',
					rootPath: '',
				},
			},
			file: undefined,
		});
		expect(parseWorkspaceInput('https://gitlab.example.com/pub/legal/handbook/-/tree/main/workspace')).toEqual({
			source: {
				kind: 'gitlab',
				gitlab: {
					origin: 'https://gitlab.example.com',
					projectPath: 'pub/legal/handbook',
					ref: 'main',
					rootPath: 'workspace',
				},
			},
			file: undefined,
		});
		expect(parseWorkspaceInput('https://gitlab.example.com/pub/handbook/-/blob/review/workspace/docs/a.md')).toEqual({
			source: {
				kind: 'gitlab',
				gitlab: {
					origin: 'https://gitlab.example.com',
					projectPath: 'pub/handbook',
					ref: 'review',
					rootPath: 'workspace',
				},
			},
			file: 'docs/a.md',
		});
	});

	it('parses studio share URLs and query strings without tokens', () => {
		const studio = parseWorkspaceInput('https://studio.example/#/?w=github&owner=acme&repo=handbook&ref=docs-review&root=workspace&file=docs/intro.md&token=secret');
		expect(studio).toEqual({
			source: githubHandbook,
			file: 'docs/intro.md',
		});
		expect(parseWorkspaceInput('w=gitlab&origin=gitlab.example.com&project=pub/handbook&ref=main&root=workspace')).toEqual({
			source: {
				kind: 'gitlab',
				gitlab: {
					origin: 'https://gitlab.example.com',
					projectPath: 'pub/handbook',
					ref: 'main',
					rootPath: 'workspace',
				},
			},
			file: undefined,
		});
		expect(parseWorkspaceQuery({ w: 'github', owner: 'acme', repo: 'handbook', token: 'nope' })).toEqual({
			source: {
				kind: 'github',
				github: { owner: 'acme', repo: 'handbook', ref: 'main', rootPath: '' },
			},
			file: undefined,
		});
	});

	it('returns null for empty or incomplete input', () => {
		expect(parseWorkspaceInput('')).toBeNull();
		expect(parseWorkspaceInput('https://github.com/only-owner')).toBeNull();
		expect(parseWorkspaceQuery({ w: 'github', owner: 'acme' })).toBeNull();
	});
});

describe('share URL helpers', () => {
	it('round-trips a GitHub link and never serializes tokens', () => {
		const params = toWorkspaceSearchParams({
			source: githubHandbook,
			file: 'docs/intro.md',
		});
		expect(params.get('w')).toBe('github');
		expect(params.get('repo')).toBe('handbook');
		expect(params.get('token')).toBeNull();
		expect(buildShareUrl({ origin: 'https://studio.example', pathname: '/' }, {
			source: githubHandbook,
			file: 'docs/intro.md',
		})).toBe('https://studio.example/#/?w=github&owner=acme&repo=handbook&ref=docs-review&root=workspace&file=docs%2Fintro.md');
		expect(describeWorkspaceSource(githubHandbook)).toBe('acme/handbook@docs-review');
		expect(toRemoteWorkspaceSource({ kind: 'sample' })).toBeNull();
		expect(toRemoteWorkspaceSource(githubHandbook)).toEqual(githubHandbook);
		expect(workspaceShareQuery(null)).toEqual({});
		expect(workspaceShareQuery({ source: githubHandbook, file: 'docs/intro.md' })).toEqual({
			w: 'github',
			owner: 'acme',
			repo: 'handbook',
			ref: 'docs-review',
			root: 'workspace',
			file: 'docs/intro.md',
		});
	});
});

describe('recent workspaces', () => {
	it('dedupes by identity, caps length, and skips bad storage rows', () => {
		const first = {
			source: githubHandbook,
			title: 'Handbook',
			openedAt: 1,
		};
		const second = {
			source: {
				kind: 'gitlab' as const,
				gitlab: {
					origin: 'https://gitlab.example.com',
					projectPath: 'pub/handbook',
					ref: 'main',
					rootPath: 'workspace',
				},
			},
			title: 'Legal',
			openedAt: 2,
		};
		const updated = upsertRecentWorkspaces(
			upsertRecentWorkspaces([first], { ...first, title: 'Handbook v2', openedAt: 3 }),
			second,
		);
		expect(updated[0]?.title).toBe('Legal');
		expect(updated[1]?.title).toBe('Handbook v2');
		expect(workspaceSourceKey(first.source)).toContain('github:acme/handbook');
		const padded = Array.from({ length: MAX_RECENT_WORKSPACES }, (_, index) => ({
			source: {
				kind: 'github' as const,
				github: { owner: 'acme', repo: `doc-${index}`, ref: 'main', rootPath: '' },
			},
			title: `Doc ${index}`,
			openedAt: index,
		}));
		expect(upsertRecentWorkspaces(padded, second)).toHaveLength(MAX_RECENT_WORKSPACES);
		expect(parseRecentWorkspaces(null)).toEqual([]);
		expect(parseRecentWorkspaces('{"kind":"github"}')).toEqual([]);
		expect(parseRecentWorkspaces(JSON.stringify([
			{ source: githubHandbook, title: 'Handbook', openedAt: 1 },
			{ source: { kind: 'gitlab' }, title: 'bad' },
			null,
		]))).toEqual([first]);
	});
});
