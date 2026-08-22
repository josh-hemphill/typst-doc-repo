<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useConfirmDialog } from '@/composables/use-confirm-dialog';
import { listedDirtyPaths } from '@/domain/unsaved-workspace.ts';

const { open, options, resolve } = useConfirmDialog();

const title = computed(() => options.value?.title ?? 'Confirm');
const message = computed(() => options.value?.message ?? '');
const extraNote = computed(() => options.value?.extraNote ?? '');
const confirmText = computed(() => options.value?.confirmText ?? 'Confirm');
const cancelText = computed(() => options.value?.cancelText ?? 'Cancel');
const saveText = computed(() => options.value?.saveText ?? 'Save');
const discardText = computed(() => options.value?.discardText ?? 'Discard');
const color = computed(() => options.value?.color ?? 'primary');
const kind = computed(() => options.value?.kind ?? 'confirm');
const isUnsaved = computed(() => kind.value === 'unsaved');
const showSave = computed(() => Boolean(options.value?.showSave));
const showDiscard = computed(() => Boolean(options.value?.showDiscard));
const isDestructive = computed(() => color.value === 'error' && !isUnsaved.value);
const dirtyList = computed(() => listedDirtyPaths(options.value?.dirtyPaths ?? []));

const cancelBtn = ref<{ $el?: HTMLElement } | null>(null);
const confirmBtn = ref<{ $el?: HTMLElement } | null>(null);
const saveBtn = ref<{ $el?: HTMLElement } | null>(null);

watch(open, async(isOpen) => {
	if (!isOpen) {
		return;
	}
	await nextTick();
	const preferred = isDestructive.value
		? cancelBtn.value
		: isUnsaved.value && showSave.value
			? saveBtn.value
			: confirmBtn.value;
	const target = isUnsaved.value && !showSave.value ? cancelBtn.value : preferred;
	const el = target?.$el ?? target;
	if (el instanceof HTMLElement) {
		el.focus();
	}
});
</script>

<template>
	<v-dialog
		:model-value="open"
		max-width="520"
		persistent
		aria-labelledby="confirm-dialog-title"
		aria-describedby="confirm-dialog-message"
		@update:model-value="(value) => { if (!value) resolve('cancel') }"
	>
		<v-card class="pa-2">
			<v-card-title
				id="confirm-dialog-title"
				class="text-h6"
			>
				{{ title }}
			</v-card-title>
			<v-card-text
				id="confirm-dialog-message"
				class="text-body-1"
			>
				<p class="mb-3">
					{{ message }}
				</p>
				<ul
					v-if="dirtyList.shown.length > 0"
					class="mb-3"
				>
					<li
						v-for="path in dirtyList.shown"
						:key="path"
					>
						{{ path }}
					</li>
					<li v-if="dirtyList.hiddenCount > 0">
						and {{ dirtyList.hiddenCount }} more
					</li>
				</ul>
				<p
					v-if="extraNote"
					class="mb-0 text-medium-emphasis"
				>
					{{ extraNote }}
				</p>
			</v-card-text>
			<v-card-actions class="justify-end flex-wrap ga-2">
				<v-btn
					ref="cancelBtn"
					variant="text"
					@click="resolve('cancel')"
				>
					{{ cancelText }}
				</v-btn>
				<v-btn
					v-if="isUnsaved && showDiscard"
					variant="text"
					color="error"
					@click="resolve('discard')"
				>
					{{ discardText }}
				</v-btn>
				<v-btn
					v-if="isUnsaved && showSave"
					ref="saveBtn"
					color="primary"
					variant="flat"
					@click="resolve('save')"
				>
					{{ saveText }}
				</v-btn>
				<v-btn
					v-else-if="!isUnsaved"
					ref="confirmBtn"
					:color="color"
					variant="flat"
					@click="resolve('confirm')"
				>
					{{ confirmText }}
				</v-btn>
			</v-card-actions>
		</v-card>
	</v-dialog>
</template>
