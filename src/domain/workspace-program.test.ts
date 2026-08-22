import { describe, expect, it } from 'vitest';
import {
	createDefaultWorkspaceProgram,
	DEFAULT_CONTENT_SET_ID,
	DEFAULT_DOCUMENT_ID,
	DEFAULT_RULE_SET_ID,
	isVersion2Program,
	parseWorkspaceManifest,
	parseWorkspaceProgram,
	toLegacyWorkspaceManifest,
} from './workspace-program.ts';

const version2 = {
	version: 2,
	title: 'Product documentation',
	contentRoots: ['docs'],
	contentSets: {
		common: {
			files: ['docs/intro.md'],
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
	},
	documents: [{
		id: 'developer-handbook',
		label: 'Developer handbook',
		metadata: 'docs/handbook.md',
		content: ['common', 'developers'],
		rules: 'handbook',
		output: 'developer-handbook.pdf',
	}],
};

describe('workspace program', () => {
	it('projects a v1 manifest into one default document without rewriting extra keys later', () => {
		const raw = JSON.stringify({
			title: 'Handbook',
			entryMarkdown: 'docs/getting-started.md',
			extraIgnored: true,
		});
		const program = parseWorkspaceProgram(raw);
		expect(program.version).toBe(1);
		expect(isVersion2Program(program)).toBe(false);
		expect(program.documents).toEqual([{
			id: DEFAULT_DOCUMENT_ID,
			label: 'Handbook',
			metadata: 'docs/getting-started.md',
			content: [DEFAULT_CONTENT_SET_ID],
			rules: DEFAULT_RULE_SET_ID,
			output: 'handbook.pdf',
		}]);
		expect(program.contentSets[DEFAULT_CONTENT_SET_ID]?.files).toEqual(['docs/getting-started.md']);
		expect(parseWorkspaceManifest(raw)).toEqual(toLegacyWorkspaceManifest(program));
		expect(JSON.parse(raw).extraIgnored).toBe(true);
	});

	it('parses a v2 manifest and still projects v1 loader fields', () => {
		const program = parseWorkspaceProgram(JSON.stringify(version2));
		expect(program.version).toBe(2);
		expect(program.documents[0]?.id).toBe('developer-handbook');
		expect(program.entryMarkdown).toBe('docs/handbook.md');
		expect(program.rulesBlocks).toBe('typst/handbook.blocks.json');
		expect(program.markdownDir).toBe('docs');
		expect(program.typstDir).toBe('typst');
		expect(parseWorkspaceManifest(JSON.stringify(version2)).entryMarkdown).toBe('docs/handbook.md');
	});

	it('rejects unsafe paths, duplicate ids, and unknown references', () => {
		expect(() => parseWorkspaceProgram('{')).toThrow(/not valid JSON/);
		expect(() => parseWorkspaceProgram(JSON.stringify({ version: 3, title: 'A' }))).toThrow(/version/);
		expect(() => parseWorkspaceProgram(JSON.stringify({
			...version2,
			documents: [{
				...version2.documents[0],
				metadata: '../secret.md',
			}],
		}))).toThrow(/safe workspace-relative path/);
		expect(() => parseWorkspaceProgram(JSON.stringify({
			...version2,
			documents: [{
				...version2.documents[0],
				output: '../out.pdf',
			}],
		}))).toThrow(/safe workspace-relative path/);
		expect(() => parseWorkspaceProgram(JSON.stringify({
			...version2,
			documents: [{
				...version2.documents[0],
				output: '/tmp/out.pdf',
			}],
		}))).toThrow(/safe workspace-relative path/);
		expect(() => parseWorkspaceProgram(JSON.stringify({
			...version2,
			contentSets: {
				...version2.contentSets,
				developers: {
					include: ['../secret/**/*.md'],
				},
			},
		}))).toThrow(/safe workspace-relative glob/);
		expect(() => parseWorkspaceProgram(JSON.stringify({
			...version2,
			contentSets: {
				...version2.contentSets,
				common: {
					...version2.contentSets.common,
					exclude: ['/etc/**'],
				},
			},
		}))).toThrow(/safe workspace-relative glob/);
		expect(() => parseWorkspaceProgram(JSON.stringify({
			...version2,
			documents: [
				version2.documents[0],
				{ ...version2.documents[0], label: 'Copy' },
			],
		}))).toThrow(/duplicate id/);
		expect(() => parseWorkspaceProgram(JSON.stringify({
			...version2,
			documents: [{
				...version2.documents[0],
				content: ['missing-set'],
			}],
		}))).toThrow(/unknown content set/);
		expect(() => parseWorkspaceProgram(JSON.stringify({
			...version2,
			documents: [{
				...version2.documents[0],
				rules: 'missing-rules',
			}],
		}))).toThrow(/unknown rule set/);
	});

	it('creates a default program from the sample layout', () => {
		const program = createDefaultWorkspaceProgram();
		expect(program.entryMarkdown).toBe('docs/getting-started.md');
		expect(program.documents[0]?.id).toBe(DEFAULT_DOCUMENT_ID);
	});
});
