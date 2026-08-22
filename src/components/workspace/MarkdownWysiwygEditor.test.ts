import type { CreateMarkdownVisualEditor, MarkdownVisualEditor } from '@/engines/markdown/crepe-visual-editor.ts';
import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { composeTypstDocument } from '@/domain/compose-typst-document.ts';
import { createDefaultTypstRuleProgram } from '@/domain/typst-rule-program.ts';
import { createMarkdownVisualEditorKey } from '@/engines/markdown/crepe-visual-editor.ts';
import MarkdownWysiwygEditor from './MarkdownWysiwygEditor.vue';

const releaseNotes = `---
title: Release notes
author: Docs team
date: 2026-08-21
---

# Release notes

## Preview engine
`;

const vuetifyStubs = {
	VSwitch: {
		props: ['modelValue', 'label'],
		emits: ['update:modelValue'],
		template: '<button type="button" :aria-pressed="String(Boolean(modelValue))" @click="$emit(\'update:modelValue\', !modelValue)">{{ label }}</button>',
	},
	VTextField: {
		props: ['modelValue', 'label'],
		emits: ['update:modelValue'],
		template: '<label>{{ label }}<input :aria-label="label" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"></label>',
	},
	VTextarea: {
		props: ['modelValue', 'label'],
		emits: ['update:modelValue'],
		template: '<label>{{ label }}<textarea :aria-label="label" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"></textarea></label>',
	},
	VAlert: {
		template: '<div role="alert"><slot /></div>',
	},
};

function lastEmittedMarkdown(wrapper: ReturnType<typeof mount>): string | undefined {
	const events = wrapper.emitted('update:modelValue');
	const last = events?.at(-1);
	return typeof last?.[0] === 'string' ? last[0] : undefined;
}

function createVisualEditorHarness(overrides: Partial<MarkdownVisualEditor> = {}): {
	createVisualEditor: CreateMarkdownVisualEditor;
	replaceBody: ReturnType<typeof vi.fn>;
	captured: { defaultValue?: string; onMarkdown?: (markdown: string) => void };
} {
	const captured: { defaultValue?: string; onMarkdown?: (markdown: string) => void } = {};
	const replaceBody = vi.fn(overrides.replaceBody ?? (async(_markdown: string) => {}));
	const createVisualEditor: CreateMarkdownVisualEditor = async(input) => {
		captured.defaultValue = input.defaultValue;
		captured.onMarkdown = input.onMarkdown;
		return {
			destroy: overrides.destroy ?? (async() => {}),
			replaceBody,
			getMarkdown: overrides.getMarkdown ?? (() => captured.defaultValue ?? ''),
		};
	};
	return { createVisualEditor, replaceBody, captured };
}

function createDeferredVisualEditor(): {
	createVisualEditor: CreateMarkdownVisualEditor;
	resolveCreate: (editor: MarkdownVisualEditor) => void;
} {
	let resolveCreate: (editor: MarkdownVisualEditor) => void = () => {};
	const pending = new Promise<MarkdownVisualEditor>((resolve) => {
		resolveCreate = resolve;
	});
	const createVisualEditor: CreateMarkdownVisualEditor = async() => pending;
	return { createVisualEditor, resolveCreate };
}

function mountEditor(
	modelValue: string,
	createVisualEditor: CreateMarkdownVisualEditor,
) {
	return mount(MarkdownWysiwygEditor, {
		props: { modelValue },
		global: {
			stubs: vuetifyStubs,
			provide: {
				[createMarkdownVisualEditorKey as symbol]: createVisualEditor,
			},
		},
	});
}

describe('markdown wysiwyg editor', () => {
	it('keeps YAML out of Crepe and preserves the preview title after a heading edit', async() => {
		const { createVisualEditor, captured } = createVisualEditorHarness();
		const wrapper = mountEditor(releaseNotes, createVisualEditor);
		await flushPromises();

		expect(captured.defaultValue).toBeDefined();
		expect(captured.defaultValue).not.toContain('---');
		expect(captured.defaultValue).toContain('# Release notes');

		await wrapper.get('button').trigger('click');
		await flushPromises();
		expect((wrapper.get('textarea').element as HTMLTextAreaElement).value.startsWith('---\n')).toBe(true);
		await wrapper.get('button').trigger('click');
		await flushPromises();

		captured.onMarkdown?.('## Preview engine updated\n');
		await flushPromises();

		const assembled = lastEmittedMarkdown(wrapper);
		expect(assembled?.startsWith('---\n')).toBe(true);
		expect(assembled).toContain('title: Release notes');
		expect(assembled).toContain('## Preview engine updated');
		expect(assembled).not.toContain('***');
		expect(composeTypstDocument({
			markdown: assembled ?? '',
			program: createDefaultTypstRuleProgram(),
		}).title).toBe('Release notes');
	});

	it('replaces the visual body when the store updates the same open path', async() => {
		const { createVisualEditor, replaceBody, captured } = createVisualEditorHarness();
		const wrapper = mountEditor(releaseNotes, createVisualEditor);
		await flushPromises();
		expect(captured.defaultValue).toContain('## Preview engine');

		await wrapper.setProps({
			modelValue: `---
title: Release notes
author: Docs team
date: 2026-08-21
---

# Remote refresh
`,
		});
		await flushPromises();

		expect(replaceBody).toHaveBeenCalled();
		expect(String(replaceBody.mock.calls.at(-1)?.[0])).toContain('# Remote refresh');
	});

	it('updates composed Typst metadata when the title field changes', async() => {
		const { createVisualEditor } = createVisualEditorHarness();
		const wrapper = mountEditor(releaseNotes, createVisualEditor);
		await flushPromises();

		await wrapper.get('input[aria-label="Title"]').setValue('Handbook');
		await flushPromises();

		const assembled = lastEmittedMarkdown(wrapper);
		expect(assembled).toContain('title: Handbook');
		expect(composeTypstDocument({
			markdown: assembled ?? '',
			program: createDefaultTypstRuleProgram(),
		}).typst).toContain('#let doc-title = "Handbook"');
	});

	it('shows the assembled document in source mode and does not invent a fence until metadata exists', async() => {
		const { createVisualEditor } = createVisualEditorHarness();
		const wrapper = mountEditor('# Hello\n', createVisualEditor);
		await flushPromises();

		await wrapper.get('button').trigger('click');
		await flushPromises();
		expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('# Hello\n');

		await wrapper.get('textarea').setValue('# Hello from source\n');
		expect(lastEmittedMarkdown(wrapper)).toBe('# Hello from source\n');
	});

	it('flushes Crepe markdown when entering source mode and ignores later visual updates', async() => {
		const { createVisualEditor, captured } = createVisualEditorHarness({
			getMarkdown: () => '## Latest visual\n',
		});
		const wrapper = mountEditor(releaseNotes, createVisualEditor);
		await flushPromises();

		await wrapper.get('button').trigger('click');
		await flushPromises();
		const source = wrapper.get('textarea').element as HTMLTextAreaElement;
		expect(source.value.startsWith('---\n')).toBe(true);
		expect(source.value).toContain('## Latest visual');

		await wrapper.get('textarea').setValue('# typed in source\n');
		captured.onMarkdown?.('## stale visual\n');
		await flushPromises();

		expect(lastEmittedMarkdown(wrapper)).toBe('# typed in source\n');
		expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('# typed in source\n');
	});

	it('destroys a Crepe instance that finishes mounting after unmount', async() => {
		const { createVisualEditor, resolveCreate } = createDeferredVisualEditor();
		const destroy = vi.fn(async() => {});
		const wrapper = mountEditor(releaseNotes, createVisualEditor);
		await flushPromises();

		wrapper.unmount();
		resolveCreate({
			destroy,
			replaceBody: async() => {},
			getMarkdown: () => '',
		});
		await flushPromises();

		expect(destroy).toHaveBeenCalled();
	});

	it('destroys a Crepe instance that finishes mounting after source mode is enabled', async() => {
		const { createVisualEditor, resolveCreate } = createDeferredVisualEditor();
		const destroy = vi.fn(async() => {});
		const wrapper = mountEditor(releaseNotes, createVisualEditor);
		await flushPromises();

		await wrapper.get('button').trigger('click');
		await flushPromises();
		resolveCreate({
			destroy,
			replaceBody: async() => {},
			getMarkdown: () => '## late mount\n',
		});
		await flushPromises();

		expect(destroy).toHaveBeenCalled();
		await wrapper.get('textarea').setValue('# typed in source\n');
		expect(lastEmittedMarkdown(wrapper)).toBe('# typed in source\n');
	});
});
