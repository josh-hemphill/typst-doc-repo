<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import { useDisplay } from 'vuetify';
import TypstPreviewPane from '@/components/workspace/TypstPreviewPane.vue';
import { workspaceFileEditorKey } from '@/domain/workspace-cache.ts';
import { useWorkspaceStore } from '@/stores/workspace';

const MarkdownWysiwygEditor = defineAsyncComponent(async() => import('@/components/workspace/MarkdownWysiwygEditor.vue'));
const TypstBlocklyEditor = defineAsyncComponent(async() => import('@/components/workspace/TypstBlocklyEditor.vue'));

const workspace = useWorkspaceStore();
const { mdAndUp } = useDisplay();

const editorTitle = computed(() => workspace.activePath ?? 'No file selected');
const markdownEditorKey = computed(() => workspaceFileEditorKey(workspace.source, workspace.activePath));
const showMarkdown = computed(() => workspace.activeKind === 'markdown');
const showRules = computed(() => workspace.activeKind === 'typst-rules');
const showRaw = computed(() => !showMarkdown.value && !showRules.value);

function onMarkdownInput(value: string): void {
	if (workspace.activePath) {
		workspace.updateFile(workspace.activePath, value);
	}
}

function onRawInput(value: string): void {
	if (workspace.activePath) {
		workspace.updateFile(workspace.activePath, value);
	}
}
</script>

<template>
	<v-container
		fluid
		class="pa-4"
	>
		<v-alert
			v-if="workspace.loadError"
			class="mb-4"
			type="error"
			variant="tonal"
		>
			{{ workspace.loadError }}
		</v-alert>
		<v-alert
			v-if="workspace.cacheWarning"
			class="mb-4"
			type="warning"
			variant="tonal"
		>
			{{ workspace.cacheWarning }}
		</v-alert>
		<v-alert
			v-if="workspace.recentsError"
			class="mb-4"
			type="warning"
			variant="tonal"
		>
			{{ workspace.recentsError }}
		</v-alert>
		<v-row
			dense
			:class="{ 'workspace-split': mdAndUp }"
		>
			<v-col
				cols="12"
				md="6"
			>
				<v-card class="h-100 pa-4">
					<div class="text-caption text-medium-emphasis mb-2">
						{{ editorTitle }}
					</div>
					<MarkdownWysiwygEditor
						v-if="showMarkdown && workspace.activeFile"
						:key="markdownEditorKey"
						:model-value="workspace.activeFile.content"
						@update:model-value="onMarkdownInput"
					/>
					<TypstBlocklyEditor
						v-else-if="showRules"
						:program="workspace.ruleProgram"
						@update:program="workspace.updateRuleProgram"
					/>
					<v-textarea
						v-else-if="showRaw && workspace.activeFile"
						:model-value="workspace.activeFile.content"
						auto-grow
						:label="editorTitle"
						@update:model-value="onRawInput"
					/>
					<v-alert
						v-else
						type="info"
						variant="tonal"
					>
						Select a Markdown file or the Typst rules program from the file tree.
					</v-alert>
				</v-card>
			</v-col>
			<v-col
				cols="12"
				md="6"
			>
				<v-card class="h-100 pa-4">
					<TypstPreviewPane
						:typst="workspace.composedTypst.typst"
						:diagnostics="workspace.composedTypst.diagnostics"
					/>
				</v-card>
			</v-col>
		</v-row>
	</v-container>
</template>
