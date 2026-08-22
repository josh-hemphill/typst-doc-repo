import { describe, expect, it } from 'vitest';
import {
	createDefaultManifest,
	getWorkspaceFileKind,
	gitlabOriginHost,
	joinWorkspacePath,
	normalizeGitlabOrigin,
	normalizeWorkspacePath,
	toWorkspaceRelative,
} from './workspace-model.ts';
import { parseWorkspaceManifest } from './workspace-program.ts';

describe('workspace-model', () => {
	it('normalizes mixed path separators', () => {
		expect(normalizeWorkspacePath('\\docs\\a.md')).toBe('docs/a.md');
		expect(joinWorkspacePath('typst', 'rules.typ')).toBe('typst/rules.typ');
		expect(toWorkspaceRelative('workspace/docs/a.md', 'workspace')).toBe('docs/a.md');
		expect(toWorkspaceRelative('workspace', 'workspace')).toBe('');
		expect(normalizeGitlabOrigin('')).toBe('https://gitlab.com');
		expect(normalizeGitlabOrigin('gitlab.example.com/api/v4')).toBe('https://gitlab.example.com');
		expect(gitlabOriginHost('https://GitLab.Example.com/api/v4')).toBe('gitlab.example.com');
	});

	it('classifies editor kinds', () => {
		expect(getWorkspaceFileKind('docs/intro.md')).toBe('markdown');
		expect(getWorkspaceFileKind('typst/rules.blocks.json')).toBe('typst-rules');
		expect(getWorkspaceFileKind('typst/rules.typ')).toBe('typst-rules');
		expect(getWorkspaceFileKind('typst/cover.typ')).toBe('typst-source');
		expect(getWorkspaceFileKind('assets/logo.svg')).toBe('other');
	});

	it('parses a valid manifest and fills defaults', () => {
		const manifest = parseWorkspaceManifest(JSON.stringify({ title: 'Handbook' }));
		expect(manifest.markdownDir).toBe('docs');
		expect(manifest.rulesBlocks).toBe('typst/rules.blocks.json');
		expect(manifest.title).toBe('Handbook');
	});

	it('rejects invalid manifests', () => {
		expect(() => parseWorkspaceManifest('{')).toThrow(/not valid JSON/);
		expect(() => parseWorkspaceManifest('[]')).toThrow(/must be an object/);
		expect(() => parseWorkspaceManifest('{}')).toThrow(/title/);
		expect(() => parseWorkspaceManifest(JSON.stringify({ title: 'A', markdownDir: 1 }))).toThrow(/markdownDir/);
	});

	it('creates a sample default manifest', () => {
		expect(createDefaultManifest().entryMarkdown).toBe('docs/getting-started.md');
	});
});
