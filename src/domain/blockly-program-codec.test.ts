import { describe, expect, it } from 'vitest';
import {
	IncompleteBlocklyGraphError,
	isIncompleteBlocklyGraph,
	programFromBlockly,
	programToBlockly,
} from './blockly-program-codec.ts';
import { createDefaultTypstRuleProgram } from './typst-rule-program.ts';

describe('blockly-program-codec', () => {
	it('round-trips the default program through Blockly JSON', () => {
		const program = createDefaultTypstRuleProgram();
		const restored = programFromBlockly(programToBlockly(program));
		expect(restored).toEqual(program);
	});

	it('round-trips every statement kind', () => {
		const program = {
			version: 1 as const,
			statements: [
				{ kind: 'set-page' as const, paper: 'a4' as const, marginMm: 20, numbering: 'i' as const },
				{ kind: 'set-text' as const, font: 'New Computer Modern', sizePt: 10, lang: 'de' },
				{ kind: 'set-par' as const, justify: false, leadingEm: 0.8, firstLineIndentEm: 1.5 },
				{ kind: 'set-heading-numbering' as const, numbering: '1.' as const },
				{ kind: 'show-heading' as const, sizePt: 18, weight: 'regular' as const },
				{ kind: 'document-meta' as const, showCover: false },
				{ kind: 'outline' as const, title: 'TOC', depth: 2 },
				{ kind: 'pagebreak' as const },
				{ kind: 'header-footer' as const, headerText: 'Acme', showPageNumber: true },
				{ kind: 'let-data' as const, name: 'classification', value: 'Internal' },
				{ kind: 'include-markdown' as const },
			],
		};
		expect(programFromBlockly(programToBlockly(program))).toEqual(program);
	});

	it('rejects unknown blocks', () => {
		expect(() => programFromBlockly({
			blocks: { blocks: [{ type: 'typst_program', inputs: { STACK: { block: { type: 'nope' } } } }] },
		})).toThrow(/Unknown Blockly block type/);
	});

	it('treats a missing stack as an incomplete graph', () => {
		expect(() => programFromBlockly({
			blocks: { blocks: [{ type: 'typst_program' }] },
		})).toThrow(IncompleteBlocklyGraphError);
		expect(isIncompleteBlocklyGraph(new IncompleteBlocklyGraphError('Typst program stack is empty.'))).toBe(true);
		expect(isIncompleteBlocklyGraph(new Error('Unknown Blockly block type "nope".'))).toBe(false);
	});
});
