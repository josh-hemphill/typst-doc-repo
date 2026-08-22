import type { BlocklyWorkspaceState } from '@/domain/blockly-program-codec.ts';
import type { CreateTypstBlocklyWorkspace } from '@/engines/blockly/typst-blockly-workspace.ts';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { programToBlockly } from '@/domain/blockly-program-codec.ts';
import { createDefaultTypstRuleProgram } from '@/domain/typst-rule-program.ts';
import { createTypstBlocklyWorkspaceKey } from '@/engines/blockly/typst-blockly-workspace.ts';
import TypstBlocklyEditor from './TypstBlocklyEditor.vue';

const vuetifyStubs = {
	VSwitch: {
		props: ['modelValue', 'label'],
		emits: ['update:modelValue'],
		template: '<button type="button" :aria-pressed="String(Boolean(modelValue))" @click="$emit(\'update:modelValue\', !modelValue)">{{ label }}</button>',
	},
	VTextarea: {
		props: ['modelValue', 'label'],
		template: '<label>{{ label }}<textarea :aria-label="label" :value="modelValue"></textarea></label>',
	},
	VAlert: {
		template: '<div role="alert"><slot /></div>',
	},
};

describe('typst blockly editor', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('does not emit an incomplete drag and surfaces a persistent decode error', async() => {
		vi.useFakeTimers();
		const program = createDefaultTypstRuleProgram();
		let state: BlocklyWorkspaceState = programToBlockly(program);
		let changeHandler: (() => void) | undefined;
		const createWorkspace: CreateTypstBlocklyWorkspace = async() => ({
			dispose: vi.fn(),
			addChangeListener(handler) {
				changeHandler = handler;
			},
			loadProgram: vi.fn(),
			saveState() {
				return state;
			},
		});
		const wrapper = mount(TypstBlocklyEditor, {
			props: { program },
			global: {
				stubs: vuetifyStubs,
				provide: {
					[createTypstBlocklyWorkspaceKey as symbol]: createWorkspace,
				},
			},
		});
		await flushPromises();
		expect(changeHandler).toBeTypeOf('function');

		state = { blocks: { blocks: [{ type: 'typst_program' }] } };
		changeHandler?.();
		await flushPromises();
		expect(wrapper.emitted('update:program')).toBeUndefined();
		expect(wrapper.text()).not.toContain('Typst program stack is empty');

		await vi.advanceTimersByTimeAsync(400);
		await flushPromises();
		expect(wrapper.emitted('update:program')).toBeUndefined();
		expect(wrapper.text()).toContain('Typst program stack is empty');

		state = {
			blocks: { blocks: [{ type: 'typst_program', inputs: { STACK: { block: { type: 'nope' } } } }] },
		};
		changeHandler?.();
		await vi.advanceTimersByTimeAsync(400);
		await flushPromises();
		expect(wrapper.text()).toMatch(/Unknown Blockly block type/);
	});
});
