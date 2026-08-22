<script setup lang="ts">
import { ref, watch } from 'vue';
import { useTypstEngine } from '@/engines/typst/typst-client';

const props = defineProps<{
	typst: string;
	diagnostics: string[];
}>();

const { status, lastError, compile } = useTypstEngine();
const svg = ref('');
const compileError = ref<string | null>(null);
const compiling = ref(false);
let generation = 0;
let debounceHandle = 0;

watch(
	() => [props.typst, status.value] as const,
	() => {
		scheduleCompile();
	},
	{ immediate: true },
);

function scheduleCompile(): void {
	window.clearTimeout(debounceHandle);
	debounceHandle = window.setTimeout(() => {
		void runCompile();
	}, 400);
}

async function runCompile(): Promise<void> {
	if (status.value !== 'ready') {
		return;
	}
	const id = ++generation;
	if (props.typst.trim().length === 0) {
		svg.value = '';
		compileError.value = null;
		compiling.value = false;
		return;
	}
	compiling.value = true;
	compileError.value = null;
	try {
		const result = await compile(props.typst, 'svg');
		if (id !== generation) {
			return;
		}
		if (result.type === 'svg') {
			svg.value = result.svg;
		}
	}
	catch(error) {
		if (id !== generation) {
			return;
		}
		compileError.value = error instanceof Error ? error.message : String(error);
	}
	finally {
		if (id === generation) {
			compiling.value = false;
		}
	}
}
</script>

<template>
	<section
		class="d-flex flex-column h-100"
		aria-label="Typst preview"
	>
		<div class="d-flex align-center justify-space-between mb-2">
			<div class="text-subtitle-2">
				Preview
			</div>
			<v-progress-circular
				v-if="compiling || status === 'loading'"
				indeterminate
				size="20"
				width="2"
				color="primary"
				aria-label="Rendering"
			/>
		</div>
		<v-alert
			v-if="status === 'loading' || status === 'idle'"
			class="mb-3"
			type="info"
			variant="tonal"
		>
			Typst WASM is loading in the background. You can keep editing; preview starts when it is ready.
		</v-alert>
		<v-alert
			v-if="lastError || compileError"
			class="mb-3"
			type="error"
			variant="tonal"
		>
			{{ compileError ?? lastError }}
		</v-alert>
		<v-alert
			v-for="diagnostic in diagnostics"
			:key="diagnostic"
			class="mb-2"
			type="warning"
			variant="tonal"
		>
			{{ diagnostic }}
		</v-alert>
		<!-- SVG is produced by the in-app Typst worker from composed source. -->
		<div
			class="typst-preview flex-grow-1 overflow-auto pa-2"
			v-html="svg"
		/>
	</section>
</template>
