import { describe, expect, it } from 'vitest';
import { requiredPathsForTarget, resolveContentSet, resolveDocumentTarget, resolveDocumentTargets } from './document-target.ts';
import { parseWorkspaceProgram } from './workspace-program.ts';

const available = [
	'docs/intro.md',
	'docs/handbook.md',
	'docs/common/a.md',
	'docs/common/z.md',
	'docs/common/drafts/skip.md',
	'docs/developer/setup.md',
	'docs/developer/api.md',
	'typst/handbook.blocks.json',
	'typst/handbook.typ',
];

const program = parseWorkspaceProgram(JSON.stringify({
	version: 2,
	title: 'Product documentation',
	contentRoots: ['docs'],
	contentSets: {
		common: {
			files: ['docs/intro.md', 'docs/missing.md'],
			include: ['docs/common/**/*.md'],
			exclude: ['docs/common/drafts/**'],
		},
		developers: {
			include: ['docs/developer/**/*.md'],
		},
	},
	ruleSets: {
		handbook: {
			blocks: 'typst/handbook.blocks.json',
			generated: 'typst/handbook.typ',
		},
		reference: {
			blocks: 'typst/reference.blocks.json',
			generated: 'typst/reference.typ',
		},
	},
	documents: [
		{
			id: 'developer-handbook',
			label: 'Developer handbook',
			metadata: 'docs/handbook.md',
			content: ['common', 'developers'],
			rules: 'handbook',
			output: 'developer-handbook.pdf',
		},
		{
			id: 'empty-guide',
			label: 'Empty guide',
			content: ['developers'],
			rules: 'reference',
			output: 'empty.pdf',
		},
	],
}));

describe('document target resolution', () => {
	it('keeps explicit files first, sorts glob matches, excludes drafts, and dedupes', () => {
		const resolved = resolveContentSet('common', program.contentSets.common, available);
		expect(resolved.sourcePaths).toEqual([
			'docs/intro.md',
			'docs/common/a.md',
			'docs/common/z.md',
		]);
		expect(resolved.missingPaths).toEqual(['docs/missing.md']);
	});

	it('concatenates content sets in document order and first occurrence wins', () => {
		const target = resolveDocumentTarget(program, available, 'developer-handbook');
		expect(target.sourcePaths).toEqual([
			'docs/intro.md',
			'docs/common/a.md',
			'docs/common/z.md',
			'docs/developer/api.md',
			'docs/developer/setup.md',
		]);
		expect(target.diagnostics.some((item) => item.code === 'missing-source' && item.path === 'docs/missing.md')).toBe(true);
		expect(target.ruleSet.blocks).toBe('typst/handbook.blocks.json');
		expect(requiredPathsForTarget(target)).toContain('docs/handbook.md');
	});

	it('reports unknown targets and empty documents', () => {
		const missing = resolveDocumentTarget(program, available, 'nope');
		expect(missing.diagnostics[0]?.code).toBe('unknown-document');
		const empty = resolveDocumentTarget(program, ['docs/intro.md'], 'empty-guide');
		expect(empty.diagnostics.some((item) => item.code === 'empty-document')).toBe(true);
		expect(resolveDocumentTargets(program, available)).toHaveLength(2);
	});
});
