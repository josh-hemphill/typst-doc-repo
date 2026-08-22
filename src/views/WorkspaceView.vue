<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import TypstPreviewPane from '@/components/workspace/TypstPreviewPane.vue';
import { useConfirmDialog } from '@/composables/use-confirm-dialog';
import { EMPTY_TYPST_RULES_MESSAGE } from '@/domain/typst-rule-program.ts';
import {
	STALE_SAVE_ANYWAY_MESSAGE,
	STALE_SAVE_ANYWAY_TITLE,
} from '@/domain/unsaved-workspace.ts';
import { workspaceFileEditorKey } from '@/domain/workspace-cache.ts';
import { useWorkspaceStore } from '@/stores/workspace';

const MarkdownWysiwygEditor = defineAsyncComponent(async() => import('@/components/workspace/MarkdownWysiwygEditor.vue'));
const TypstBlocklyEditor = defineAsyncComponent(async() => import('@/components/workspace/TypstBlocklyEditor.vue'));

const workspace = useWorkspaceStore();
const { mdAndUp } = useDisplay();
const { confirm } = useConfirmDialog();
const showRulesSource = ref(false);

const editorTitle = computed(() => workspace.activePath ?? 'No file selected');
const markdownEditorKey = computed(() => workspaceFileEditorKey(workspace.source, workspace.activePath));
const showMarkdown = computed(() => workspace.activeKind === 'markdown');
const showRules = computed(() => workspace.activeKind === 'typst-rules');
const showRaw = computed(() => !showMarkdown.value && !showRules.value);
const rulesError = computed(() => workspace.ruleProgramState.error);
const showRulesJson = computed(() => Boolean(rulesError.value) || showRulesSource.value);
const rulesJson = computed(() => workspace.files[workspace.rulesBlocksPath]?.content ?? '');
const canMountBlockly = computed(() => {
	return Boolean(workspace.ruleProgramState.program) && !rulesError.value && !showRulesSource.value;
});

watch(() => workspace.activePath, () => {
	showRulesSource.value = false;
});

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

function onRulesJsonInput(value: string): void {
	workspace.updateRulesSource(value);
	if (!workspace.ruleProgramState.error) {
		showRulesSource.value = false;
	}
}

async function onResetRules(): Promise<void> {
	const confirmed = await confirm({
		title: 'Reset Typst rules?',
		message: 'Replace the current rules file with the default program and regenerate Typst. Unpublished edits to this file will be lost.',
		confirmText: 'Reset to default',
		cancelText: 'Keep current rules',
		color: 'error',
	});
	if (!confirmed) {
		return;
	}
	workspace.resetRuleProgramToDefault();
	showRulesSource.value = false;
}

async function retryRemote(): Promise<void> {
	try {
		await workspace.retryRemoteWorkspace();
	}
	catch {
		// loadError is already set by the store.
	}
}

async function onSaveLocalAnyway(): Promise<void> {
	const confirmed = await confirm({
		title: STALE_SAVE_ANYWAY_TITLE,
		message: STALE_SAVE_ANYWAY_MESSAGE,
		confirmText: 'Save local copy anyway',
		cancelText: 'Keep Save disabled',
		color: 'warning',
	});
	if (!confirmed) {
		return;
	}
	workspace.allowStaleSave();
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
			:type="workspace.remoteUnreachable ? 'warning' : 'error'"
			variant="tonal"
		>
			<p class="mb-0">
				{{ workspace.loadError }}
			</p>
			<div
				v-if="workspace.remoteUnreachable"
				class="d-flex flex-wrap ga-2 mt-3"
			>
				<v-btn
					variant="tonal"
					color="primary"
					prepend-icon="$refresh"
					:loading="workspace.loading"
					@click="retryRemote"
				>
					Retry connection
				</v-btn>
				<v-btn
					v-if="!workspace.staleSaveConfirmed"
					variant="text"
					@click="onSaveLocalAnyway"
				>
					Save local copy anyway
				</v-btn>
			</div>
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
					<template v-else-if="showRules">
						<v-alert
							v-if="workspace.ruleProgramState.usedDefault"
							class="mb-3"
							type="info"
							variant="tonal"
						>
							{{ EMPTY_TYPST_RULES_MESSAGE }}
						</v-alert>
						<v-alert
							v-if="rulesError"
							class="mb-3"
							type="error"
							variant="tonal"
						>
							<p class="mb-3">
								{{ rulesError }}
							</p>
							<p class="mb-3">
								Preview is not using default US Letter rules. Fix the JSON or reset the program before Save.
							</p>
							<div class="d-flex flex-wrap ga-2">
								<v-btn
									variant="tonal"
									color="primary"
									@click="showRulesSource = true"
								>
									Fix in source
								</v-btn>
								<v-btn
									variant="flat"
									color="error"
									@click="onResetRules"
								>
									Reset to default program
								</v-btn>
							</div>
						</v-alert>
						<v-textarea
							v-if="showRulesJson"
							class="mb-3"
							:model-value="rulesJson"
							auto-grow
							label="Typst rules JSON"
							aria-label="Typst rules JSON"
							@update:model-value="onRulesJsonInput"
						/>
						<TypstBlocklyEditor
							v-else-if="canMountBlockly && workspace.ruleProgramState.program"
							:program="workspace.ruleProgramState.program"
							@update:program="workspace.updateRuleProgram"
						/>
					</template>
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
