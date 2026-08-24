<script setup lang="ts">
import { computed } from 'vue';
import { isVendoredTypstPackagePath } from '@/domain/typst-packages.ts';
import { getWorkspaceFileKind } from '@/domain/workspace-model.ts';
import { useWorkspaceStore } from '@/stores/workspace';

const workspace = useWorkspaceStore();

const items = computed(() => workspace.fileList.filter((file) => {
	if (isVendoredTypstPackagePath(file.path)) {
		return false;
	}
	const kind = getWorkspaceFileKind(file.path);
	return kind !== 'other' || file.path === 'workspace.json';
}));

function iconFor(path: string): string {
	const kind = getWorkspaceFileKind(path);
	if (kind === 'markdown') {
		return '$languageMarkdownOutline';
	}
	if (kind === 'typst-rules') {
		return '$puzzleOutline';
	}
	if (kind === 'typst-source') {
		return '$fileCodeOutline';
	}
	return '$fileDocumentOutline';
}

function isDirty(path: string): boolean {
	return workspace.dirtyPaths.includes(path);
}
</script>

<template>
	<nav aria-label="Workspace files">
		<v-list
			density="compact"
			nav
		>
			<v-list-subheader>Files</v-list-subheader>
			<v-list-item
				v-for="file in items"
				:key="file.path"
				:title="file.path"
				:prepend-icon="iconFor(file.path)"
				:active="workspace.activePath === file.path"
				:subtitle="isDirty(file.path) ? 'Unsaved' : undefined"
				@click="workspace.selectFile(file.path)"
			/>
		</v-list>
	</nav>
</template>
