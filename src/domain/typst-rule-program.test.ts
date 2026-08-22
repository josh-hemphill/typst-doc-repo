import { describe, expect, it } from 'vitest';
import {
	createDefaultTypstRuleProgram,
	parseTypstRuleProgram,
	validateTypstRuleProgram,
} from './typst-rule-program.ts';

describe('typst-rule-program', () => {
	it('round-trips the default program', () => {
		const program = createDefaultTypstRuleProgram();
		const parsed = parseTypstRuleProgram(JSON.stringify(program));
		expect(parsed).toEqual(program);
		expect(parsed.statements.some((statement) => statement.kind === 'include-markdown')).toBe(true);
	});

	it('rejects unknown versions and kinds', () => {
		expect(() => parseTypstRuleProgram('{"version":2,"statements":[]}')).toThrow(/Unsupported/);
		expect(() => validateTypstRuleProgram({ version: 1, statements: [{ kind: 'explode' }] })).toThrow(/unknown kind/);
		expect(() => parseTypstRuleProgram('nope')).toThrow(/not valid JSON/);
	});

	it('validates let-data identifiers and numeric ranges', () => {
		expect(() => validateTypstRuleProgram({
			version: 1,
			statements: [{ kind: 'let-data', name: '1bad', value: 'x' }],
		})).toThrow(/invalid data name/);
		expect(() => validateTypstRuleProgram({
			version: 1,
			statements: [{ kind: 'set-page', paper: 'a4', marginMm: 400, numbering: '1' }],
		})).toThrow(/between/);
	});
});
