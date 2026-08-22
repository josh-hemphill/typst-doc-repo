<script setup lang="ts">
import type { MarkdownFrontmatter } from '@/domain/markdown-frontmatter.ts';
import type { CreateMarkdownVisualEditor } from '@/engines/markdown/crepe-visual-editor.ts';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
	compactFrontmatter,
	MARKDOWN_FRONTMATTER_FIELDS,
	markdownDocumentsEquivalent,
	parseMarkdownFrontmatter,
	serializeMarkdownDocument,
} from '@/domain/markdown-frontmatter.ts';
import {
	createCrepeVisualEditor,
	createMarkdownVisualEditorKey,
} from '@/engines/markdown/crepe-visual-editor.ts';

const props = defineProps<{
	modelValue: string;
}>();

const emit = defineEmits<{
	'update:modelValue': [value: string];
}>();

const createVisualEditor = inject<CreateMarkdownVisualEditor>(
	createMarkdownVisualEditorKey,
	createCrepeVisualEditor,
);

const host = ref<HTMLDivElement | null>(null);
const loadError = ref<string | null>(null);
const sourceMode = ref(false);
const sourceText = ref(props.modelValue);
const title = ref('');
const author = ref('');
const date = ref('');
const extraFrontmatter = ref<MarkdownFrontmatter>({});
const bodyText = ref('');
const lastEmitted = ref(props.modelValue);

let visualEditor: Awaited<ReturnType<CreateMarkdownVisualEditor>> | null = null;
let visualMountGeneration = 0;

const showMetadataFields = computed(() => !sourceMode.value);

onMounted(() => {
	applyDocument(props.modelValue);
	lastEmitted.value = props.modelValue;
	void mountVisualEditor();
});

onBeforeUnmount(() => {
	invalidateVisualMount();
	void destroyVisualEditor();
});

watch(() => props.modelValue, (value) => {
	if (markdownDocumentsEquivalent(value, lastEmitted.value)) {
		return;
	}
	applyDocument(value);
	lastEmitted.value = value;
	if (!sourceMode.value) {
		void syncVisualBody(bodyText.value);
	}
});

watch(sourceMode, async(isSource) => {
	if (isSource) {
		invalidateVisualMount();
		const latestBody = visualEditor?.getMarkdown() ?? bodyText.value;
		bodyText.value = latestBody;
		emitAssembled(latestBody);
		return;
	}
	applyDocument(sourceText.value);
	await nextTick();
	void syncVisualBody(bodyText.value);
});

function currentFrontmatter(): MarkdownFrontmatter {
	return compactFrontmatter({
		title: title.value,
		author: author.value,
		date: date.value,
		...extraFrontmatter.value,
	});
}

function assemble(body: string): string {
	return serializeMarkdownDocument({
		frontmatter: currentFrontmatter(),
		body,
	});
}

function applyDocument(markdown: string): void {
	const parsed = parseMarkdownFrontmatter(markdown);
	title.value = parsed.frontmatter.title ?? '';
	author.value = parsed.frontmatter.author ?? '';
	date.value = parsed.frontmatter.date ?? '';
	const extra: MarkdownFrontmatter = {};
	for (const [key, value] of Object.entries(parsed.frontmatter)) {
		if ((MARKDOWN_FRONTMATTER_FIELDS as readonly string[]).includes(key)) {
			continue;
		}
		extra[key] = value;
	}
	extraFrontmatter.value = extra;
	bodyText.value = parsed.body;
	sourceText.value = markdown;
}

function emitAssembled(body: string): void {
	const next = assemble(body);
	if (markdownDocumentsEquivalent(next, props.modelValue)) {
		lastEmitted.value = props.modelValue;
		sourceText.value = props.modelValue;
		return;
	}
	lastEmitted.value = next;
	sourceText.value = next;
	emit('update:modelValue', next);
}

function onMetadataFieldInput(): void {
	emitAssembled(bodyText.value);
}

function onSourceInput(value: string): void {
	sourceText.value = value;
	applyDocument(value);
	lastEmitted.value = value;
	emit('update:modelValue', value);
}

function onVisualMarkdown(markdown: string): void {
	if (sourceMode.value) {
		return;
	}
	bodyText.value = markdown;
	emitAssembled(markdown);
}

function invalidateVisualMount(): void {
	visualMountGeneration += 1;
}

function canKeepVisualMount(generation: number): boolean {
	return generation === visualMountGeneration && Boolean(host.value) && !sourceMode.value;
}

async function destroyVisualEditor(): Promise<void> {
	const current = visualEditor;
	visualEditor = null;
	if (current) {
		await current.destroy();
	}
}

async function mountVisualEditor(): Promise<void> {
	if (sourceMode.value || !host.value) {
		return;
	}
	const generation = ++visualMountGeneration;
	await destroyVisualEditor();
	if (!canKeepVisualMount(generation) || !host.value) {
		return;
	}
	try {
		const editor = await createVisualEditor({
			root: host.value,
			defaultValue: bodyText.value,
			onMarkdown: onVisualMarkdown,
		});
		if (!canKeepVisualMount(generation)) {
			await editor.destroy();
			return;
		}
		visualEditor = editor;
		loadError.value = null;
	}
	catch(error) {
		if (generation !== visualMountGeneration) {
			return;
		}
		loadError.value = error instanceof Error ? error.message : String(error);
		sourceMode.value = true;
		sourceText.value = assemble(bodyText.value);
	}
}

async function syncVisualBody(body: string): Promise<void> {
	if (sourceMode.value) {
		return;
	}
	if (!visualEditor) {
		await mountVisualEditor();
		return;
	}
	const generation = ++visualMountGeneration;
	const editor = visualEditor;
	try {
		await editor.replaceBody(body);
	}
	catch {
		if (generation !== visualMountGeneration) {
			return;
		}
		await mountVisualEditor();
		return;
	}
	if (generation !== visualMountGeneration && visualEditor !== editor) {
		await editor.destroy();
	}
}
</script>

<template>
	<div class="d-flex flex-column h-100">
		<div class="d-flex align-center justify-space-between mb-2">
			<div class="text-subtitle-2">
				Markdown
			</div>
			<v-switch
				v-model="sourceMode"
				label="Markdown source"
				hide-details
				density="compact"
				color="primary"
			/>
		</div>
		<v-alert
			v-if="loadError"
			class="mb-3"
			type="warning"
			variant="tonal"
		>
			Visual editor failed to load. Using the Markdown source editor.
			{{ loadError }}
		</v-alert>
		<div
			v-if="showMetadataFields"
			class="markdown-frontmatter mb-3"
		>
			<v-text-field
				v-model="title"
				label="Title"
				aria-label="Title"
				density="compact"
				hide-details
				autocomplete="off"
				@update:model-value="onMetadataFieldInput"
			/>
			<v-text-field
				v-model="author"
				label="Author"
				aria-label="Author"
				density="compact"
				hide-details
				autocomplete="off"
				@update:model-value="onMetadataFieldInput"
			/>
			<v-text-field
				v-model="date"
				label="Date"
				aria-label="Date"
				density="compact"
				hide-details
				autocomplete="off"
				@update:model-value="onMetadataFieldInput"
			/>
		</div>
		<v-textarea
			v-if="sourceMode"
			:model-value="sourceText"
			auto-grow
			label="Markdown"
			aria-label="Markdown source"
			@update:model-value="onSourceInput"
		/>
		<div
			v-show="!sourceMode"
			ref="host"
			class="milkdown-host flex-grow-1"
		/>
	</div>
</template>
