<script setup lang="ts">
import type { WorkspaceLink } from '@/domain/workspace-link.ts';
import type { WorkspaceMenuEntry } from '@/domain/workspace-recent.ts';
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useToast } from '@/composables/use-toast';
import { useUnsavedWorkspace } from '@/composables/use-unsaved-workspace';
import {
	connectorMissingMessage,
	GITHUB_HOSTED_MESSAGE,
	messageForStudioError,
} from '@/domain/studio-error.ts';
import { ROLE_COPY } from '@/domain/unsaved-workspace.ts';
import {
	buildShareUrl,
	describeWorkspaceSource,
	parseWorkspaceInput,
	parseWorkspaceQuery,
} from '@/domain/workspace-link.ts';
import { DEFAULT_GITLAB_ORIGIN, DEFAULT_WORKSPACE_REF, gitlabOriginHost } from '@/domain/workspace-model.ts';
import { useRuntimeStore } from '@/stores/runtime';
import { useWorkspaceStore } from '@/stores/workspace';

type RemoteProvider = 'github' | 'gitlab';

const open = defineModel<boolean>({ default: false });
const workspace = useWorkspaceStore();
const runtime = useRuntimeStore();
const toast = useToast();
const { promptLeave } = useUnsavedWorkspace();
const route = useRoute();
const router = useRouter();
const provider = ref<RemoteProvider>('github');
const repoUrl = ref('');
const form = reactive({
	owner: '',
	repo: '',
	origin: DEFAULT_GITLAB_ORIGIN,
	projectPath: '',
	ref: DEFAULT_WORKSPACE_REF,
	rootPath: 'workspace',
	githubToken: workspace.githubToken,
	gitlabToken: workspace.gitlabToken,
});
const connecting = ref(false);
const recentsLabel = computed(() => runtime.isHosted ? 'Repos you have opened' : 'In this browser');
const originHost = computed(() => gitlabOriginHost(form.origin));
const gitlabConnectionReady = computed(() => workspace.hasGitlabConnector(form.origin));
const providerItems = computed(() => {
	if (runtime.isHosted) {
		return [{ title: 'GitLab (gitlab.com or self-hosted)', value: 'gitlab' }];
	}
	return [
		{ title: 'GitHub', value: 'github' },
		{ title: 'GitLab (gitlab.com or self-hosted)', value: 'gitlab' },
	];
});

function workspaceIcon(kind: 'sample' | 'github' | 'gitlab'): string {
	if (kind === 'gitlab') {
		return '$gitlab';
	}
	if (kind === 'github') {
		return '$github';
	}
	return '$fileDocumentOutline';
}

const formLink = computed((): WorkspaceLink | null => {
	if (provider.value === 'gitlab') {
		if (!form.projectPath.trim()) {
			return null;
		}
		return {
			source: {
				kind: 'gitlab',
				gitlab: {
					origin: form.origin.trim() || DEFAULT_GITLAB_ORIGIN,
					projectPath: form.projectPath.trim(),
					ref: form.ref.trim() || DEFAULT_WORKSPACE_REF,
					rootPath: form.rootPath.trim(),
				},
			},
		};
	}
	if (!form.owner.trim() || !form.repo.trim()) {
		return null;
	}
	return {
		source: {
			kind: 'github',
			github: {
				owner: form.owner.trim(),
				repo: form.repo.trim(),
				ref: form.ref.trim() || DEFAULT_WORKSPACE_REF,
				rootPath: form.rootPath.trim(),
			},
		},
	};
});

watch(open, (isOpen) => {
	if (!isOpen) {
		return;
	}
	const fromQuery = parseWorkspaceQuery(route.query);
	const stored = workspace.readStoredRemote();
	if (runtime.isHosted) {
		provider.value = 'gitlab';
	}
	if (fromQuery) {
		if (rejectHostedGithub(fromQuery)) {
			repoUrl.value = buildShareUrl(window.location, fromQuery);
		}
		else {
			applyLink(fromQuery);
			repoUrl.value = buildShareUrl(window.location, fromQuery);
		}
	}
	else if (stored?.kind === 'gitlab' || stored?.kind === 'github') {
		if (!rejectHostedGithub({ source: stored })) {
			applyLink({ source: stored });
		}
		repoUrl.value = '';
	}
	form.githubToken = workspace.githubToken;
	form.gitlabToken = workspace.gitlabTokenFor(form.origin);
});

watch(() => form.origin, (origin) => {
	form.gitlabToken = workspace.gitlabTokenFor(origin);
});

watch(repoUrl, (value) => {
	const parsed = parseWorkspaceInput(value);
	if (!parsed) {
		return;
	}
	if (runtime.isHosted && parsed.source.kind === 'github') {
		return;
	}
	applyLink(parsed);
});

function rejectHostedGithub(link: WorkspaceLink): boolean {
	if (!runtime.isHosted || link.source.kind !== 'github') {
		return false;
	}
	toast.show(GITHUB_HOSTED_MESSAGE, { color: 'error' });
	return true;
}

function applyLink(link: WorkspaceLink): void {
	if (link.source.kind === 'gitlab') {
		provider.value = 'gitlab';
		form.origin = link.source.gitlab.origin;
		form.projectPath = link.source.gitlab.projectPath;
		form.ref = link.source.gitlab.ref;
		form.rootPath = link.source.gitlab.rootPath;
		return;
	}
	provider.value = 'github';
	form.owner = link.source.github.owner;
	form.repo = link.source.github.repo;
	form.ref = link.source.github.ref;
	form.rootPath = link.source.github.rootPath;
}

function showRemoteError(error: unknown, kind: 'github' | 'gitlab' | 'generic'): void {
	toast.show(messageForStudioError(error, kind), { color: 'error' });
}

async function connect(): Promise<void> {
	const link = formLink.value;
	if (!link) {
		toast.show('Paste a repository URL or fill in the host details.', { color: 'error' });
		return;
	}
	if (rejectHostedGithub(link)) {
		return;
	}
	connecting.value = true;
	try {
		const token = runtime.isHosted
			? ''
			: link.source.kind === 'gitlab' ? form.gitlabToken.trim() : form.githubToken.trim();
		const opened = await workspace.openWorkspaceLinkGuarded(link, promptLeave, token);
		if (!opened) {
			return;
		}
		toast.success(`Opened ${describeWorkspaceSource(link.source)}.`);
		open.value = false;
	}
	catch(error) {
		showRemoteError(error, link.source.kind);
	}
	finally {
		connecting.value = false;
	}
}

async function retryGitlabConnection(): Promise<void> {
	workspace.refreshGitlabConnectors();
	if (workspace.hasGitlabConnector(form.origin)) {
		toast.success(`GitLab connection ready for ${originHost.value}.`);
		return;
	}
	toast.show(connectorMissingMessage(originHost.value), { color: 'warning' });
}

async function openMenu(entry: WorkspaceMenuEntry): Promise<void> {
	connecting.value = true;
	try {
		const opened = await workspace.openMenuEntryGuarded(entry, promptLeave);
		if (!opened) {
			return;
		}
		toast.success(`Opened ${entry.title}.`);
		open.value = false;
	}
	catch(error) {
		showRemoteError(error, entry.kind === 'sample' ? 'generic' : entry.kind);
	}
	finally {
		connecting.value = false;
	}
}

async function useSample(): Promise<void> {
	const opened = await workspace.loadSampleGuarded(promptLeave);
	if (!opened) {
		return;
	}
	await router.replace({ query: {} });
	toast.success('Loaded bundled sample workspace.');
	open.value = false;
}

async function copyStudioLink(): Promise<void> {
	const link = formLink.value;
	if (!link) {
		toast.show('Add a repository URL or host details before copying a link.', { color: 'error' });
		return;
	}
	try {
		await navigator.clipboard.writeText(buildShareUrl(window.location, link));
		toast.success('Copied studio link. It does not include a token.');
	}
	catch {
		toast.show('Could not copy to the clipboard.', { color: 'error' });
	}
}
</script>

<template>
	<v-dialog
		v-model="open"
		max-width="600"
		aria-labelledby="connect-repo-title"
	>
		<v-card>
			<v-card-title id="connect-repo-title">
				Open a workspace
			</v-card-title>
			<v-card-text>
				<p
					v-if="runtime.isHosted"
					class="text-body-2 mb-4"
				>
					{{ ROLE_COPY }}
					Paste a GitLab or studio URL. Switching the instance URL uses that host’s
					Power Platform connection — tokens stay in the connection, not in this app.
					<strong>Save</strong> publishes the current workspace back to its branch.
				</p>
				<p
					v-else
					class="text-body-2 mb-4"
				>
					Developers send a studio or GitHub/GitLab URL. You can hop between
					unrelated projects and GitLab instances; each instance keeps its own
					token in this browser session. <strong>Save</strong> publishes the
					current workspace back to its branch.
				</p>
				<v-text-field
					v-model="repoUrl"
					label="Repository or studio URL"
					hint="Paste github.com/…, a hosted GitLab project, or a Typst Doc Studio share link."
					persistent-hint
					autocomplete="off"
				/>
				<v-select
					v-model="provider"
					class="mt-4"
					:items="providerItems"
					label="Host"
				/>
				<template v-if="provider === 'github'">
					<v-text-field
						v-model="form.owner"
						label="Owner"
						autocomplete="off"
					/>
					<v-text-field
						v-model="form.repo"
						label="Repository"
						autocomplete="off"
					/>
				</template>
				<template v-else>
					<v-text-field
						v-model="form.origin"
						label="GitLab instance URL"
						hint="gitlab.com or a self-hosted origin such as https://gitlab.example.com"
						persistent-hint
						autocomplete="off"
					/>
					<v-text-field
						v-model="form.projectPath"
						class="mt-4"
						label="Project path"
						hint="Full path including subgroups, for example group/sub/project"
						persistent-hint
						autocomplete="off"
					/>
					<v-alert
						v-if="runtime.isHosted"
						class="mt-4"
						:type="gitlabConnectionReady ? 'success' : 'warning'"
						variant="tonal"
					>
						<div class="d-flex align-center flex-wrap ga-2">
							<span>
								{{ gitlabConnectionReady
									? `GitLab connection ready for ${originHost}.`
									: `GitLab connection is not connected for ${originHost}. Create a connection for that instance in Power Apps, then retry. This app cannot open consent.` }}
							</span>
							<v-btn
								size="small"
								variant="text"
								prepend-icon="$refresh"
								aria-label="Retry GitLab connection"
								@click="retryGitlabConnection"
							>
								Retry
							</v-btn>
						</div>
					</v-alert>
				</template>
				<v-text-field
					v-model="form.ref"
					:class="provider === 'gitlab' ? 'mt-4' : undefined"
					label="Branch"
					hint="Use a review branch so official main stays stable until you merge."
					persistent-hint
					autocomplete="off"
				/>
				<v-text-field
					v-model="form.rootPath"
					class="mt-4"
					label="Workspace directory"
					hint="Folder that contains workspace.json. Leave blank for repo root."
					persistent-hint
					autocomplete="off"
				/>
				<v-text-field
					v-if="provider === 'github' && !runtime.isHosted"
					v-model="form.githubToken"
					class="mt-4"
					label="GitHub token"
					type="password"
					hint="Stored in this browser session only. Needed for private repos and Save."
					persistent-hint
					autocomplete="off"
				/>
				<v-text-field
					v-else-if="provider === 'gitlab' && !runtime.isHosted"
					v-model="form.gitlabToken"
					class="mt-4"
					label="GitLab personal access token"
					type="password"
					hint="Stored in this browser session only, per GitLab instance. Switching the instance URL loads that host’s token. Use read_repository and write_repository (or api)."
					persistent-hint
					autocomplete="off"
				/>
				<nav
					v-if="workspace.menuEntries.length > 0"
					class="mt-6"
					:aria-label="recentsLabel"
				>
					<div class="text-subtitle-2 mb-2">
						{{ recentsLabel }}
					</div>
					<v-list
						density="compact"
						border
					>
						<v-list-item
							v-for="entry in workspace.menuEntries"
							:key="entry.key"
							:title="entry.title"
							:subtitle="entry.subtitle"
							:prepend-icon="workspaceIcon(entry.kind)"
							@click="openMenu(entry)"
						/>
					</v-list>
				</nav>
			</v-card-text>
			<v-card-actions class="flex-wrap ga-2 pa-4">
				<v-btn
					v-if="!runtime.isHosted"
					variant="text"
					@click="useSample"
				>
					Use sample
				</v-btn>
				<v-btn
					variant="text"
					prepend-icon="$contentCopy"
					:disabled="!formLink"
					@click="copyStudioLink"
				>
					Copy studio link
				</v-btn>
				<v-spacer />
				<v-btn
					variant="text"
					@click="open = false"
				>
					Cancel
				</v-btn>
				<v-btn
					color="primary"
					variant="flat"
					:loading="connecting"
					@click="connect"
				>
					Open workspace
				</v-btn>
			</v-card-actions>
		</v-card>
	</v-dialog>
</template>
