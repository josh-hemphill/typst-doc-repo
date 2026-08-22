<script setup lang="ts">
import type { TypstRuleProgram } from '@/domain/typst-rule-program.ts';
import type { CreateTypstBlocklyWorkspace } from '@/engines/blockly/typst-blockly-workspace.ts';
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { createBlocklyProgramListener } from '@/domain/blockly-program-listener.ts';
import { generateTypstFromProgram } from '@/domain/typst-from-program.ts';
import {
	createTypstBlocklyWorkspace,
	createTypstBlocklyWorkspaceKey,
} from '@/engines/blockly/typst-blockly-workspace.ts';

const props = defineProps<{
	program: TypstRuleProgram;
}>();

const emit = defineEmits<{
	'update:program': [value: TypstRuleProgram];
}>();

const createWorkspace = inject<CreateTypstBlocklyWorkspace>(
	createTypstBlocklyWorkspaceKey,
	createTypstBlocklyWorkspace,
);

const host = ref<HTMLDivElement | null>(null);
const loadError = ref<string | null>(null);
const decodeError = ref<string | null>(null);
const generatedSource = ref(generateTypstFromProgram(props.program).source);
const showSource = ref(false);

let workspace: Awaited<ReturnType<CreateTypstBlocklyWorkspace>> | null = null;
let applyingExternal = false;
const listener = createBlocklyProgramListener({
	readState: () => workspace?.saveState() ?? { blocks: { blocks: [] } },
	onProgram(program) {
		generatedSource.value = generateTypstFromProgram(program).source;
		emit('update:program', program);
	},
	onError(message) {
		decodeError.value = message;
	},
});

onMounted(() => {
	void mountBlockly();
});

onBeforeUnmount(() => {
	listener.dispose();
	workspace?.dispose();
	workspace = null;
});

watch(() => props.program, (program) => {
	generatedSource.value = generateTypstFromProgram(program).source;
	if (!workspace || applyingExternal) {
		return;
	}
	applyingExternal = true;
	try {
		workspace.loadProgram(program);
		decodeError.value = null;
	}
	finally {
		applyingExternal = false;
	}
}, { deep: true });

function onWorkspaceChange(): void {
	if (applyingExternal || !workspace) {
		return;
	}
	listener.notify();
}

async function mountBlockly(): Promise<void> {
	if (!host.value) {
		return;
	}
	try {
		applyingExternal = true;
		workspace = await createWorkspace({
			root: host.value,
			program: props.program,
		});
		workspace.addChangeListener(onWorkspaceChange);
		loadError.value = null;
	}
	catch(error) {
		loadError.value = error instanceof Error ? error.message : String(error);
		showSource.value = true;
	}
	finally {
		applyingExternal = false;
	}
}
</script>

<template>
	<div class="d-flex flex-column h-100">
		<div class="d-flex align-center justify-space-between mb-2">
			<div class="text-subtitle-2">
				Typst rules
			</div>
			<v-switch
				v-model="showSource"
				label="Generated Typst"
				hide-details
				density="compact"
				color="primary"
			/>
		</div>
		<v-alert
			v-if="loadError"
			class="mb-3"
			type="error"
			variant="tonal"
		>
			Blockly failed to load. {{ loadError }}
		</v-alert>
		<v-alert
			v-if="decodeError"
			class="mb-3"
			type="error"
			variant="tonal"
		>
			{{ decodeError }}
		</v-alert>
		<v-textarea
			v-if="showSource || loadError"
			:model-value="generatedSource"
			readonly
			auto-grow
			label="Generated Typst"
			aria-label="Generated Typst source"
		/>
		<div
			v-show="!showSource && !loadError"
			ref="host"
			class="blockly-host flex-grow-1"
		/>
	</div>
</template>
