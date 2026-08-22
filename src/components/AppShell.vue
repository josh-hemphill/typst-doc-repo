<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import AppToast from '@/components/AppToast.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ConnectRepoDialog from '@/components/ConnectRepoDialog.vue';
import WorkspaceFileTree from '@/components/workspace/WorkspaceFileTree.vue';
import { useToast } from '@/composables/use-toast';
import { appConfig } from '@/config/app.config.ts';
import { cachedWorkspaceSubtitle, workspaceCacheKey } from '@/domain/workspace-cache.ts';
import {
	buildShareUrl,
	parseWorkspaceQuery,
	workspaceShareQuery,
} from '@/domain/workspace-link.ts';
import { useTypstEngine } from '@/engines/typst/typst-client';
import { useWorkspaceStore } from '@/stores/workspace';

const { mdAndUp } = useDisplay();
const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const toast = useToast();
const { status, lastError, compile, compileMode } = useTypstEngine();
const drawerOpen = ref(false);
const connectOpen = ref(false);
const exporting = ref(false);
const bootReady = ref(false);

const connectIcon = computed(() => workspace.source.kind === 'gitlab' ? '$gitlab' : '$github');

function workspaceIcon(kind: 'sample' | 'github' | 'gitlab'): string {
	if (kind === 'gitlab') {
		return '$gitlab';
	}
	if (kind === 'github') {
		return '$github';
	}
	return '$fileDocumentOutline';
}

const typstChip = computed(() => {
	if (status.value === 'ready') {
		const mainThread = compileMode.value === 'main';
		return {
			color: 'success',
			text: mainThread ? 'Typst ready (main thread)' : 'Typst ready',
			icon: '$checkCircleOutline',
		};
	}
	if (status.value === 'loading') {
		return { color: 'info', text: 'Typst loading…', icon: '$cloudDownloadOutline' };
	}
	if (status.value === 'error' || status.value === 'unavailable') {
		return { color: 'error', text: 'Typst unavailable', icon: '$alertCircleOutline' };
	}
	return { color: 'warning', text: 'Typst idle', icon: '$cloudDownloadOutline' };
});

onMounted(async() => {
	window.addEventListener('beforeunload', persistOnLeave);
	const incoming = parseWorkspaceQuery(route.query);
	if (incoming) {
		try {
			await workspace.openWorkspaceLink(incoming);
		}
		catch {
			connectOpen.value = true;
		}
	}
	else if (workspace.cachedWorkspaces[0]) {
		await workspace.openCachedWorkspace(workspace.cachedWorkspaces[0]);
	}
	else {
		await workspace.loadSample();
	}
	bootReady.value = true;
	syncShareQuery();
});

onUnmounted(() => {
	window.removeEventListener('beforeunload', persistOnLeave);
});

function persistOnLeave(): void {
	workspace.persistLocalWorkspace();
}

watch(() => workspace.shareLink, () => {
	if (bootReady.value) {
		syncShareQuery();
	}
});

function syncShareQuery(): void {
	void router.replace({ query: workspaceShareQuery(workspace.shareLink) });
}

async function openCached(index: number): Promise<void> {
	const entry = workspace.cachedWorkspaces[index];
	if (!entry) {
		return;
	}
	try {
		await workspace.openCachedWorkspace(entry);
		toast.success(`Opened ${entry.title}.`);
	}
	catch(error) {
		toast.show(error instanceof Error ? error.message : String(error), { color: 'error' });
		connectOpen.value = true;
	}
}

async function saveWorkspace(): Promise<void> {
	try {
		const count = await workspace.saveRemote();
		const host = workspace.source.kind === 'gitlab' ? 'GitLab' : 'GitHub';
		toast.success(`Saved ${count} file${count === 1 ? '' : 's'} to ${host}.`);
	}
	catch(error) {
		toast.show(error instanceof Error ? error.message : String(error), { color: 'error' });
	}
}

async function copyShareLink(): Promise<void> {
	if (!workspace.shareLink) {
		connectOpen.value = true;
		return;
	}
	try {
		await navigator.clipboard.writeText(buildShareUrl(window.location, workspace.shareLink));
		toast.success('Copied workspace link. It does not include your token.');
	}
	catch {
		toast.show('Could not copy to the clipboard.', { color: 'error' });
	}
}

async function exportPdf(): Promise<void> {
	exporting.value = true;
	try {
		const result = await compile(workspace.composedTypst.typst, 'pdf');
		if (result.type !== 'pdf') {
			throw new Error('Typst did not return a PDF.');
		}
		const blob = new Blob([result.pdf], { type: 'application/pdf' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = `${workspace.composedTypst.title.replaceAll(' ', '-')}.pdf`;
		link.click();
		URL.revokeObjectURL(url);
		toast.success('Downloaded PDF.');
	}
	catch(error) {
		toast.show(error instanceof Error ? error.message : String(error), { color: 'error' });
	}
	finally {
		exporting.value = false;
	}
}
</script>

<template>
	<v-app>
		<a
			href="#main-content"
			class="skip-link"
		>
			Skip to content
		</a>
		<v-navigation-drawer
			v-model="drawerOpen"
			:permanent="mdAndUp"
			:temporary="!mdAndUp"
			width="280"
		>
			<div class="pa-4">
				<div class="text-subtitle-1 font-weight-medium">
					{{ workspace.title }}
				</div>
				<div class="text-caption text-medium-emphasis">
					{{ workspace.sourceLabel }}
				</div>
			</div>
			<WorkspaceFileTree />
		</v-navigation-drawer>
		<v-app-bar
			flat
			color="surface"
			border
		>
			<v-progress-linear
				v-if="workspace.loading"
				indeterminate
				absolute
				location="bottom"
				color="primary"
			/>
			<v-app-bar-nav-icon
				v-if="!mdAndUp"
				aria-label="Open file tree"
				@click="drawerOpen = !drawerOpen"
			/>
			<v-app-bar-title>
				{{ appConfig.brand.name }}
			</v-app-bar-title>
			<v-chip
				class="mr-2"
				size="small"
				:color="typstChip.color"
				variant="tonal"
				:prepend-icon="typstChip.icon"
				:title="lastError ?? typstChip.text"
			>
				{{ typstChip.text }}
			</v-chip>
			<v-menu>
				<template #activator="{ props: menuProps }">
					<v-btn
						variant="text"
						:prepend-icon="connectIcon"
						v-bind="menuProps"
					>
						Workspaces
					</v-btn>
				</template>
				<v-list min-width="280">
					<v-list-subheader>In this browser</v-list-subheader>
					<v-list-item
						v-for="(entry, index) in workspace.cachedWorkspaces"
						:key="workspaceCacheKey(entry.source)"
						:title="entry.title"
						:subtitle="cachedWorkspaceSubtitle(entry)"
						:active="workspaceCacheKey(entry.source) === workspaceCacheKey(workspace.source)"
						:prepend-icon="workspaceIcon(entry.source.kind)"
						@click="openCached(index)"
					/>
					<v-list-item
						v-if="workspace.cachedWorkspaces.length === 0"
						title="No local workspaces yet"
						subtitle="Open a repo link to start one"
						disabled
					/>
					<v-divider class="my-2" />
					<v-list-item
						title="Open workspace…"
						subtitle="Paste a studio, GitHub, or GitLab URL"
						prepend-icon="$folderOpenOutline"
						@click="connectOpen = true"
					/>
					<v-list-item
						title="Copy studio link"
						subtitle="Send to reviewers and publishers"
						prepend-icon="$contentCopy"
						:disabled="!workspace.shareLink"
						@click="copyShareLink"
					/>
				</v-list>
			</v-menu>
			<v-btn
				variant="text"
				prepend-icon="$link"
				aria-label="Copy workspace link"
				:disabled="!workspace.shareLink"
				@click="copyShareLink"
			>
				Copy link
			</v-btn>
			<v-btn
				variant="text"
				prepend-icon="$contentSaveOutline"
				:disabled="!workspace.isDirty || !workspace.canSaveRemote"
				:loading="workspace.saving"
				@click="saveWorkspace"
			>
				Save
			</v-btn>
			<v-btn
				class="mr-2"
				color="primary"
				variant="flat"
				prepend-icon="$filePdfBox"
				:loading="exporting"
				:disabled="status !== 'ready'"
				@click="exportPdf"
			>
				Export PDF
			</v-btn>
		</v-app-bar>
		<v-main>
			<div
				id="main-content"
				tabindex="-1"
			>
				<slot />
			</div>
		</v-main>
		<AppToast />
		<ConfirmDialog />
		<ConnectRepoDialog v-model="connectOpen" />
	</v-app>
</template>
