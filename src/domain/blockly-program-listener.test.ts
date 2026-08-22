import { describe, expect, it, vi } from 'vitest';
import { programToBlockly } from './blockly-program-codec.ts';
import { createBlocklyProgramListener } from './blockly-program-listener.ts';
import { createDefaultTypstRuleProgram } from './typst-rule-program.ts';

describe('blockly program listener', () => {
	it('emits a valid program immediately and ignores an incomplete drag until debounce', () => {
		vi.useFakeTimers();
		const program = createDefaultTypstRuleProgram();
		let state = programToBlockly(program);
		const onProgram = vi.fn();
		const onError = vi.fn();
		const listener = createBlocklyProgramListener({
			readState: () => state,
			onProgram,
			onError,
			debounceMs: 400,
		});

		listener.notify();
		expect(onProgram).toHaveBeenCalledWith(program);
		expect(onError).toHaveBeenCalledWith(null);

		onProgram.mockClear();
		onError.mockClear();
		state = { blocks: { blocks: [{ type: 'typst_program' }] } };
		listener.notify();
		expect(onProgram).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();

		vi.advanceTimersByTime(400);
		expect(onProgram).not.toHaveBeenCalled();
		expect(onError).toHaveBeenCalledWith('Typst program stack is empty.');
		listener.dispose();
		vi.useRealTimers();
	});

	it('surfaces a persistent invalid workspace after debounce', () => {
		vi.useFakeTimers();
		const onProgram = vi.fn();
		const onError = vi.fn();
		const listener = createBlocklyProgramListener({
			readState: () => ({
				blocks: { blocks: [{ type: 'typst_program', inputs: { STACK: { block: { type: 'nope' } } } }] },
			}),
			onProgram,
			onError,
			debounceMs: 400,
		});
		listener.notify();
		expect(onError).not.toHaveBeenCalled();
		vi.advanceTimersByTime(400);
		expect(onProgram).not.toHaveBeenCalled();
		expect(onError.mock.calls.at(-1)?.[0]).toMatch(/Unknown Blockly block type/);
		listener.dispose();
		vi.useRealTimers();
	});
});
