<script setup lang="ts">
import type { WorkspaceMenuEntry } from '@/domain/workspace-recent.ts';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { createWorkspaceRecentsPort } from '@/adapters/dataverse-recents.ts';
import AppToast from '@/components/AppToast.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ConnectRepoDialog from '@/components/ConnectRepoDialog.vue';
import WorkspaceFileTree from '@/components/workspace/WorkspaceFileTree.vue';
import { useToast } from '@/composables/use-toast';
import { useUnsavedWorkspace } from '@/composables/use-unsaved-workspace';
import { appConfig, SETUP_BANNER_STORAGE_KEY } from '@/config/app.config.ts';
import { messageForStudioError } from '@/domain/studio-error.ts';
import {
	applyBeforeUnloadGuard,
	COPY_LINK_DISABLED_HINT,
	EXPORT_PDF_WAIT_HINT,
	ROLE_COPY,
} from '@/domain/unsaved-workspace.ts';
import { workspaceCacheKey } from '@/domain/workspace-cache.ts';
import {
	buildShareUrl,
	parseWorkspaceQuery,
	workspaceShareQuery,
} from '@/domain/workspace-link.ts';
import { chooseWorkspaceBoot, resolveDataverseNaming } from '@/domain/workspace-recent.ts';
import { useTypstEngine } from '@/engines/typst/typst-client';
import { WorkspaceRecentService } from '@/generated/services/WorkspaceRecentService.ts';
import { useRuntimeStore } from '@/stores/runtime';
import { useWorkspaceStore } from '@/stores/workspace';

const { mdAndUp } = useDisplay();
const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const runtime = useRuntimeStore();
const toast = useToast();
const { promptLeave, promptSaveReview } = useUnsavedWorkspace();
const { status, lastError, compile, compileMode } = useTypstEngine();
const drawerOpen = ref(false);
const connectOpen = ref(false);
const exporting = ref(false);
const bootReady = ref(false);
const setupBannerDismissed = ref(localStorage.getItem(SETUP_BANNER_STORAGE_KEY) === '1');

const connectIcon = computed(() => workspace.source.kind === 'gitlab' ? '$gitlab' : '$github');
const showSetupBanner = computed(() => appConfig.features.showSetupBanner && !setupBannerDismissed.value);
const setupBannerText = computed(() => runtime.isHosted
	? ROLE_COPY
	: 'Local edits stay in this browser until you Save to GitHub or GitLab.');

function workspaceIcon(kind: 'sample' | 'github' | 'gitlab'): string {
	if (kind === 'gitlab') {
		return '$gitlab';
	}
	if (kind === 'github') {
		return '$github';
	}
	return '$fileDocumentOutline';
}

const workspacesLabel = computed(() => runtime.isHosted ? 'Repos you have opened' : 'In this browser');

const typstChip = computed(() => {
	const modeTitle = compileMode.value === 'main'
		? 'Typst compile mode: main thread'
		: 'Typst compile mode: worker';
	if (status.value === 'ready') {
		return {
			color: 'success',
			text: 'Preview ready',
			icon: '$checkCircleOutline',
			title: lastError.value ?? modeTitle,
		};
	}
	if (status.value === 'loading' || status.value === 'idle') {
		return { color: 'info', text: 'Preview loading', icon: '$cloudDownloadOutline', title: modeTitle };
	}
	if (status.value === 'error' || status.value === 'unavailable') {
		return {
			color: 'error',
			text: 'Preview unavailable',
			icon: '$alertCircleOutline',
			title: lastError.value ?? modeTitle,
		};
	}
	return { color: 'warning', text: 'Preview loading', icon: '$cloudDownloadOutline', title: modeTitle };
});

const exportPdfTitle = computed(() => {
	if (workspace.ruleProgramState.error) {
		return workspace.ruleProgramState.error;
	}
	if (status.value !== 'ready') {
		return EXPORT_PDF_WAIT_HINT;
	}
	return undefined;
});

const copyLinkTitle = computed(() => workspace.shareLink ? undefined : COPY_LINK_DISABLED_HINT);

onMounted(async() => {
	window.addEventListener('beforeunload', persistOnLeave);
	const host = await runtime.ensureResolved();
	if (host.kind === 'hosted') {
		workspace.enableHostedGitlab();
		const naming = resolveDataverseNaming(import.meta.env);
		await workspace.enableHostedRecents(createWorkspaceRecentsPort({
			hosted: true,
			client: WorkspaceRecentService,
			prefix: naming.prefix,
			optionValuePrefix: naming.optionValuePrefix,
		}));
	}
	const choice = chooseWorkspaceBoot({
		hosted: host.kind === 'hosted',
		link: parseWorkspaceQuery(route.query),
		recents: workspace.hostedRecents,
		cached: workspace.cachedWorkspaces,
	});
	try {
		if (choice.kind === 'link') {
			await workspace.openWorkspaceLink(choice.link);
		}
		else if (choice.kind === 'recent') {
			await workspace.openRecent(choice.recent);
		}
		else if (choice.kind === 'cached') {
			await workspace.openCachedWorkspace(choice.cached);
		}
		else if (choice.kind === 'sample') {
			await workspace.loadSample();
		}
		else {
			connectOpen.value = true;
		}
	}
	catch(error) {
		const context = choice.kind === 'link'
			? choice.link.source.kind
			: choice.kind === 'recent'
				? choice.recent.source.kind
				: choice.kind === 'cached' && choice.cached.source.kind !== 'sample'
					? choice.cached.source.kind
					: 'generic';
		toast.show(messageForStudioError(error, context), { color: 'error' });
		connectOpen.value = true;
	}
	bootReady.value = true;
	syncShareQuery();
});

onUnmounted(() => {
	window.removeEventListener('beforeunload', persistOnLeave);
});

function persistOnLeave(event: BeforeUnloadEvent): void {
	workspace.persistLocalWorkspace();
	applyBeforeUnloadGuard(event, workspace.isDirty);
}

watch(() => workspace.shareLink, () => {
	if (bootReady.value) {
		syncShareQuery();
	}
});

function syncShareQuery(): void {
	void router.replace({ query: workspaceShareQuery(workspace.shareLink) });
}

function showStudioError(error: unknown, context: 'gitlab' | 'github' | 'typst' | 'generic'): void {
	toast.show(messageForStudioError(error, context), { color: 'error' });
}

function dismissSetupBanner(): void {
	setupBannerDismissed.value = true;
	localStorage.setItem(SETUP_BANNER_STORAGE_KEY, '1');
}

async function openMenu(entry: WorkspaceMenuEntry): Promise<void> {
	try {
		const opened = await workspace.openMenuEntryGuarded(entry, promptLeave);
		if (opened) {
			toast.success(`Opened ${entry.title}.`);
		}
	}
	catch(error) {
		showStudioError(error, entry.kind === 'sample' ? 'generic' : entry.kind);
	}
}

async function saveWorkspace(): Promise<void> {
	if (workspace.saveDisabledReason) {
		return;
	}
	try {
		const choice = await promptSaveReview();
		if (choice !== 'save') {
			return;
		}
		const count = await workspace.saveRemote();
		const host = workspace.source.kind === 'gitlab' ? 'GitLab' : 'GitHub';
		toast.success(`Saved ${count} file${count === 1 ? '' : 's'} to ${host}.`);
	}
	catch(error) {
		const context = workspace.source.kind === 'gitlab'
			? 'gitlab'
			: workspace.source.kind === 'github' ? 'github' : 'generic';
		showStudioError(error, context);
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
		showStudioError(error, 'typst');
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
				<div class="text-caption text-medium-emphasis text-wrap">
					{{ appConfig.brand.tagline }}
				</div>
			</v-app-bar-title>
			<v-chip
				class="mr-2"
				size="small"
				:color="typstChip.color"
				variant="tonal"
				:prepend-icon="typstChip.icon"
				:title="typstChip.title"
			>
				{{ typstChip.text }}
			</v-chip>
			<v-chip
				v-if="runtime.isHosted && runtime.host.userName"
				class="mr-2"
				size="small"
				variant="tonal"
				prepend-icon="$accountOutline"
			>
				{{ runtime.host.userName }}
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
					<v-list-subheader>{{ workspacesLabel }}</v-list-subheader>
					<v-list-item
						v-for="entry in workspace.menuEntries"
						:key="entry.key"
						:title="entry.title"
						:subtitle="entry.subtitle"
						:active="entry.key === workspaceCacheKey(workspace.source)"
						:prepend-icon="workspaceIcon(entry.kind)"
						@click="openMenu(entry)"
					/>
					<v-list-item
						v-if="workspace.menuEntries.length === 0"
						:title="runtime.isHosted ? 'No repos yet' : 'No local workspaces yet'"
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
						:subtitle="workspace.shareLink ? 'Send to reviewers and publishers' : copyLinkTitle"
						prepend-icon="$contentCopy"
						:disabled="!workspace.shareLink"
						@click="copyShareLink"
					/>
				</v-list>
			</v-menu>
			<v-chip
				v-if="workspace.isDirty"
				class="mr-2"
				size="small"
				color="warning"
				variant="tonal"
			>
				Local changes · {{ workspace.dirtyPaths.length }}
			</v-chip>
			<v-tooltip
				:text="workspace.saveDisabledReason ?? ''"
				:disabled="!workspace.saveDisabledReason"
				location="bottom"
			>
				<template #activator="{ props: saveTooltipProps }">
					<span
						v-bind="saveTooltipProps"
						class="d-inline-block"
					>
						<v-btn
							variant="text"
							prepend-icon="$contentSaveOutline"
							:disabled="Boolean(workspace.saveDisabledReason)"
							:loading="workspace.saving"
							@click="saveWorkspace"
						>
							Save
						</v-btn>
					</span>
				</template>
			</v-tooltip>
			<v-tooltip
				:text="exportPdfTitle ?? ''"
				:disabled="!exportPdfTitle"
				location="bottom"
			>
				<template #activator="{ props: exportTooltipProps }">
					<span
						v-bind="exportTooltipProps"
						class="d-inline-block mr-2"
					>
						<v-btn
							color="primary"
							variant="flat"
							prepend-icon="$filePdfBox"
							:loading="exporting"
							:disabled="status !== 'ready' || Boolean(workspace.ruleProgramState.error)"
							@click="exportPdf"
						>
							Export PDF
						</v-btn>
					</span>
				</template>
			</v-tooltip>
		</v-app-bar>
		<v-main>
			<div
				v-if="!bootReady"
				class="d-flex justify-center pa-12"
			>
				<v-progress-circular
					indeterminate
					color="primary"
					aria-label="Loading workspace"
				/>
			</div>
			<div
				v-else
				id="main-content"
				tabindex="-1"
			>
				<v-banner
					v-if="showSetupBanner"
					class="mb-0"
					color="primary"
					lines="one"
				>
					{{ setupBannerText }}
					<template #actions>
						<v-btn
							variant="text"
							@click="dismissSetupBanner"
						>
							Got it
						</v-btn>
					</template>
				</v-banner>
				<slot />
			</div>
		</v-main>
		<AppToast />
		<ConfirmDialog />
		<ConnectRepoDialog v-model="connectOpen" />
	</v-app>
</template>
