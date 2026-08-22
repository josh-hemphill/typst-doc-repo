/**
 * Thin typed wrapper around Blockly inject/load/save for the Typst rules island.
 */
import type { InjectionKey } from 'vue';
import type { BlocklyWorkspaceState } from '@/domain/blockly-program-codec.ts';
import type { TypstRuleProgram } from '@/domain/typst-rule-program.ts';
import { programToBlockly } from '@/domain/blockly-program-codec.ts';

export interface TypstBlocklyWorkspace {
	dispose: () => void;
	addChangeListener: (handler: () => void) => void;
	loadProgram: (program: TypstRuleProgram) => void;
	saveState: () => BlocklyWorkspaceState;
}

export type CreateTypstBlocklyWorkspace = (input: {
	root: HTMLElement;
	program: TypstRuleProgram;
}) => Promise<TypstBlocklyWorkspace>;

export const createTypstBlocklyWorkspaceKey: InjectionKey<CreateTypstBlocklyWorkspace> = Symbol('createTypstBlocklyWorkspace');

interface BlocklyInjectedWorkspace {
	dispose: () => void;
	addChangeListener: (handler: () => void) => void;
	getTopBlocks: (ordered: boolean) => Array<{ setDeletable: (deletable: boolean) => void }>;
}

interface BlocklyRuntime {
	setLocale: (messages: Record<string, string>) => void;
	defineBlocksWithJsonArray: (json: object[]) => void;
	inject: (root: Element, options: {
		toolbox: unknown;
		move: { scrollbars: boolean; drag: boolean; wheel: boolean };
		trashcan: boolean;
		renderer: string;
	}) => BlocklyInjectedWorkspace;
	serialization: {
		workspaces: {
			load: (state: object, workspace: BlocklyInjectedWorkspace) => void;
			save: (workspace: BlocklyInjectedWorkspace) => BlocklyWorkspaceState;
		};
	};
}

/**
 * Injects Blockly and loads a Typst program into the workspace.
 */
export const createTypstBlocklyWorkspace: CreateTypstBlocklyWorkspace = async(input) => {
	const Blockly = await import('blockly/core') as unknown as BlocklyRuntime;
	const En = await import('blockly/msg/en');
	const { TYPST_BLOCK_DEFINITIONS, TYPST_BLOCKLY_TOOLBOX } = await import('@/engines/blockly/typst-blocks.ts');
	Blockly.setLocale(En as unknown as Record<string, string>);
	Blockly.defineBlocksWithJsonArray(TYPST_BLOCK_DEFINITIONS);
	const instance = Blockly.inject(input.root, {
		toolbox: TYPST_BLOCKLY_TOOLBOX,
		move: { scrollbars: true, drag: true, wheel: true },
		trashcan: true,
		renderer: 'geras',
	});
	Blockly.serialization.workspaces.load(programToBlockly(input.program), instance);
	instance.getTopBlocks(false)[0]?.setDeletable(false);
	return {
		dispose() {
			instance.dispose();
		},
		addChangeListener(handler) {
			instance.addChangeListener(handler);
		},
		loadProgram(program) {
			Blockly.serialization.workspaces.load(programToBlockly(program), instance);
			instance.getTopBlocks(false)[0]?.setDeletable(false);
		},
		saveState() {
			return Blockly.serialization.workspaces.save(instance);
		},
	};
};
