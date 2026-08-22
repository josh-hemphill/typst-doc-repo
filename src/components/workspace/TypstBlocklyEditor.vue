<script setup lang="ts">
import type { TypstRuleProgram } from '@/domain/typst-rule-program.ts';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { programFromBlockly, programToBlockly } from '@/domain/blockly-program-codec.ts';
import { generateTypstFromProgram } from '@/domain/typst-from-program.ts';

const props = defineProps<{
	program: TypstRuleProgram;
}>();

const emit = defineEmits<{
	'update:program': [value: TypstRuleProgram];
}>();

const host = ref<HTMLDivElement | null>(null);
const loadError = ref<string | null>(null);
const generatedSource = ref(generateTypstFromProgram(props.program).source);
const showSource = ref(false);
let workspace: {
	dispose: () => void;
	addChangeListener: (handler: () => void) => void;
	removeChangeListener: (handler: () => void) => void;
} | null = null;
let applyingExternal = false;
let BlocklyRuntime: typeof import('blockly/core') | null = null;

onMounted(() => {
	void mountBlockly();
});

onBeforeUnmount(() => {
	workspace?.dispose();
	workspace = null;
});

watch(() => props.program, (program) => {
	generatedSource.value = generateTypstFromProgram(program).source;
	if (!workspace || !BlocklyRuntime || applyingExternal) {
		return;
	}
	applyingExternal = true;
	BlocklyRuntime.serialization.workspaces.load(programToBlockly(program), workspace as never);
	applyingExternal = false;
}, { deep: true });

function onWorkspaceChange(): void {
	if (!workspace || !BlocklyRuntime || applyingExternal) {
		return;
	}
	try {
		const state = BlocklyRuntime.serialization.workspaces.save(workspace as never);
		const program = programFromBlockly(state);
		generatedSource.value = generateTypstFromProgram(program).source;
		emit('update:program', program);
	}
	catch {
		// Incomplete stacks while dragging are ignored until the program is valid again.
	}
}

async function mountBlockly(): Promise<void> {
	if (!host.value) {
		return;
	}
	try {
		const Blockly = await import('blockly/core');
		const En = await import('blockly/msg/en');
		const { TYPST_BLOCK_DEFINITIONS, TYPST_BLOCKLY_TOOLBOX } = await import('@/engines/blockly/typst-blocks.ts');
		Blockly.setLocale(En as unknown as { [key: string]: string });
		Blockly.defineBlocksWithJsonArray(TYPST_BLOCK_DEFINITIONS as never);
		const instance = Blockly.inject(host.value, {
			toolbox: TYPST_BLOCKLY_TOOLBOX,
			move: { scrollbars: true, drag: true, wheel: true },
			trashcan: true,
			renderer: 'geras',
		});
		Blockly.serialization.workspaces.load(programToBlockly(props.program), instance);
		const top = instance.getTopBlocks(false)[0];
		top?.setDeletable(false);
		instance.addChangeListener(onWorkspaceChange);
		workspace = instance;
		BlocklyRuntime = Blockly;
	}
	catch(error) {
		loadError.value = error instanceof Error ? error.message : String(error);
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
