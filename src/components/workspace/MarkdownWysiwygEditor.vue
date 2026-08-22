<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{
	modelValue: string;
}>();

const emit = defineEmits<{
	'update:modelValue': [value: string];
}>();

const host = ref<HTMLDivElement | null>(null);
const loadError = ref<string | null>(null);
const sourceMode = ref(false);
const sourceText = ref(props.modelValue);
let crepe: { destroy: () => Promise<unknown> | void } | null = null;

onMounted(() => {
	void mountCrepe();
});

onBeforeUnmount(() => {
	void crepe?.destroy();
	crepe = null;
});

watch(() => props.modelValue, (value) => {
	sourceText.value = value;
});

function onSourceInput(value: string): void {
	sourceText.value = value;
	emit('update:modelValue', value);
}

async function mountCrepe(): Promise<void> {
	if (!host.value) {
		return;
	}
	try {
		const { Crepe } = await import('@milkdown/crepe');
		await import('@milkdown/crepe/theme/frame.css');
		const instance = new Crepe({
			root: host.value,
			defaultValue: props.modelValue,
		});
		instance.on((listener) => {
			listener.markdownUpdated((_ctx, markdown) => {
				emit('update:modelValue', markdown);
			});
		});
		await instance.create();
		crepe = instance;
	}
	catch(error) {
		loadError.value = error instanceof Error ? error.message : String(error);
		sourceMode.value = true;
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
