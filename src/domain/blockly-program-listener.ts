import type { BlocklyWorkspaceState } from './blockly-program-codec.ts';
import type { TypstRuleProgram } from './typst-rule-program.ts';
import { programFromBlockly } from './blockly-program-codec.ts';

export const BLOCKLY_PROGRAM_DECODE_MS = 400;

export interface BlocklyProgramListener {
	notify: () => void;
	dispose: () => void;
}

/**
 * Emits a valid Blockly program immediately; surfaces leftover decode errors after a drag debounce.
 */
export function createBlocklyProgramListener(input: {
	readState: () => BlocklyWorkspaceState;
	onProgram: (program: TypstRuleProgram) => void;
	onError: (message: string | null) => void;
	debounceMs?: number;
	schedule?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
	cancel?: (handle: ReturnType<typeof setTimeout>) => void;
}): BlocklyProgramListener {
	const debounceMs = input.debounceMs ?? BLOCKLY_PROGRAM_DECODE_MS;
	const schedule = input.schedule ?? setTimeout;
	const cancel = input.cancel ?? clearTimeout;
	let timer: ReturnType<typeof setTimeout> | null = null;

	function clearTimer(): void {
		if (timer !== null) {
			cancel(timer);
			timer = null;
		}
	}

	function decode(reportError: boolean): void {
		try {
			const program = programFromBlockly(input.readState());
			clearTimer();
			input.onError(null);
			input.onProgram(program);
		}
		catch(error) {
			if (!reportError) {
				clearTimer();
				timer = schedule(() => {
					timer = null;
					decode(true);
				}, debounceMs);
				return;
			}
			input.onError(error instanceof Error ? error.message : String(error));
		}
	}

	return {
		notify() {
			decode(false);
		},
		dispose() {
			clearTimer();
		},
	};
}
