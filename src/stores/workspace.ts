import type { WorkspaceRecentsPort } from '@/adapters/dataverse-recents.ts';
import type { GitlabConnectorBinding } from '@/config/gitlab-connector-bindings.ts';
import type { TypstRuleProgram } from '@/domain/typst-rule-program.ts';
import type { UnsavedLeaveChoice } from '@/domain/unsaved-workspace.ts';
import type { CachedWorkspace } from '@/domain/workspace-cache.ts';
import type { WorkspaceLink } from '@/domain/workspace-link.ts';
import type {
	GithubWorkspaceRef,
	GitlabWorkspaceRef,
	LoadedWorkspace,
	WorkspaceFile,
	WorkspaceSource,
} from '@/domain/workspace-model.ts';
import type { WorkspaceMenuEntry, WorkspaceRecentRecord } from '@/domain/workspace-recent.ts';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { createNoopRecentsPort } from '@/adapters/dataverse-recents.ts';
import { loadGithubWorkspace } from '@/adapters/github-workspace.ts';
import { loadGitlabWorkspace } from '@/adapters/gitlab-workspace.ts';
import {
	createGithubWorkspaceRemote,
	createGitlabWorkspaceRemote,
} from '@/adapters/remote-factory.ts';
import { loadSampleWorkspace } from '@/adapters/sample-workspace.ts';
import { writeDirtyWorkspaceFiles } from '@/adapters/workspace-remote.ts';
import { appConfig } from '@/config/app.config.ts';
import {
	findGitlabConnectorBinding,
	resolveGitlabConnectorBindings,
} from '@/config/gitlab-connector-bindings.ts';
import { composeTypstDocument } from '@/domain/compose-typst-document.ts';
import {
	GITLAB_TOKENS_STORAGE_KEY,
	gitlabTokenForOrigin,
	LEGACY_GITLAB_TOKEN_STORAGE_KEY,
	parseGitlabTokenMap,
	serializeGitlabTokenMap,
	upsertGitlabToken,
} from '@/domain/gitlab-credentials.ts';
import { messageForStudioError } from '@/domain/studio-error.ts';
import { generateTypstFromProgram } from '@/domain/typst-from-program.ts';
import {
	createDefaultTypstRuleProgram,
	INVALID_TYPST_RULES_SAVE_MESSAGE,
	resolveTypstRuleProgram,
} from '@/domain/typst-rule-program.ts';
import {
	CLEAN_SAVE_HINT,
	confirmUnsavedLeave,
	SAMPLE_LOCAL_ONLY_SAVE_HINT,
	SAVING_HINT,
	STALE_REMOTE_SAVE_HINT,

} from '@/domain/unsaved-workspace.ts';
import {
	findCachedWorkspace,
	localSnapshotForRefresh,
	mergeRemoteIntoLocal,
	parseWorkspaceCache,
	upsertCachedWorkspace,
	workspaceCacheKey,
} from '@/domain/workspace-cache.ts';
import { describeWorkspaceSource, toRemoteWorkspaceSource, workspaceSourceKey } from '@/domain/workspace-link.ts';
import { getWorkspaceFileKind, normalizeGitlabOrigin } from '@/domain/workspace-model.ts';
import {
	buildWorkspaceMenu,
	preferredRecentFile,
	workspaceRecentFromSource,
} from '@/domain/workspace-recent.ts';

const GITHUB_TOKEN_KEY = 'typst-doc-studio.github-token';
const GITHUB_REF_KEY = 'typst-doc-studio.github-ref';
const REMOTE_REF_KEY = 'typst-doc-studio.remote-ref';
const CACHE_KEY = 'typst-doc-studio.workspace-cache';
const PERSIST_DELAY_MS = 400;

export const useWorkspaceStore = defineStore('workspace', () => {
	const source = ref<WorkspaceSource>({ kind: 'sample' });
	const title = ref(appConfig.brand.name);
	const files = ref<Record<string, WorkspaceFile>>({});
	const dirtyPaths = ref<string[]>([]);
	const activePath = ref<string | null>(null);
	const loadError = ref<string | null>(null);
	const cacheWarning = ref<string | null>(null);
	const remoteUnreachable = ref(false);
	const staleSaveConfirmed = ref(false);
	const loading = ref(false);
	const githubToken = ref(sessionStorage.getItem(GITHUB_TOKEN_KEY) ?? '');
	const gitlabTokens = ref(parseGitlabTokenMap(
		sessionStorage.getItem(GITLAB_TOKENS_STORAGE_KEY),
		sessionStorage.getItem(LEGACY_GITLAB_TOKEN_STORAGE_KEY),
	));
	const saving = ref(false);
	const cachedWorkspaces = ref<CachedWorkspace[]>(parseWorkspaceCache(localStorage.getItem(CACHE_KEY)));
	const hostedRecents = ref<WorkspaceRecentRecord[]>([]);
	const recentsHosted = ref(false);
	const recentsError = ref<string | null>(null);
	const gitlabHosted = ref(false);
	const gitlabBindings = ref<GitlabConnectorBinding[]>([]);
	const markdownDir = ref('docs');
	const rulesBlocksPath = ref('typst/rules.blocks.json');
	const rulesTypstPath = ref('typst/rules.typ');
	const entryMarkdown = ref('docs/getting-started.md');
	let persistTimer: ReturnType<typeof setTimeout> | null = null;
	let recentsPort: WorkspaceRecentsPort = createNoopRecentsPort();
	let openGeneration = 0;

	function beginOpen(): number {
		openGeneration += 1;
		return openGeneration;
	}

	function isCurrentOpen(generation: number): boolean {
		return generation === openGeneration;
	}

	const fileList = computed(() => Object.values(files.value).sort((left, right) => left.path.localeCompare(right.path)));
	const markdownFiles = computed(() => fileList.value.filter((file) => getWorkspaceFileKind(file.path) === 'markdown'));
	const activeFile = computed(() => (activePath.value ? files.value[activePath.value] ?? null : null));
	const isDirty = computed(() => dirtyPaths.value.length > 0);
	const activeKind = computed(() => (activePath.value ? getWorkspaceFileKind(activePath.value) : 'other'));
	const canSaveRemote = computed(() => source.value.kind === 'github' || source.value.kind === 'gitlab');
	const canPublishSave = computed(() => {
		if (!canSaveRemote.value) {
			return false;
		}
		return !remoteUnreachable.value || staleSaveConfirmed.value;
	});
	const remoteHostLabel = computed(() => {
		const remote = toRemoteWorkspaceSource(source.value);
		if (!remote) {
			return null;
		}
		const host = remote.kind === 'gitlab' ? 'GitLab' : 'GitHub';
		return `${host} ${describeWorkspaceSource(remote)}`;
	});
	const sourceLabel = computed(() => {
		const remote = toRemoteWorkspaceSource(source.value);
		const base = remote ? describeWorkspaceSource(remote) : 'Bundled sample';
		return isDirty.value ? `${base} · local changes` : base;
	});

	const shareLink = computed((): WorkspaceLink | null => {
		const remote = toRemoteWorkspaceSource(source.value);
		if (!remote) {
			return null;
		}
		return {
			source: remote,
			file: activePath.value ?? undefined,
		};
	});

	const menuEntries = computed((): WorkspaceMenuEntry[] => buildWorkspaceMenu({
		hosted: recentsHosted.value,
		recents: hostedRecents.value,
		cached: cachedWorkspaces.value,
	}));

	const ruleProgramState = computed(() => resolveTypstRuleProgram(files.value[rulesBlocksPath.value]?.content));
	const ruleProgram = computed(() => ruleProgramState.value.program);
	const saveBlockedReason = computed(() => {
		if (!ruleProgramState.value.error) {
			return null;
		}
		const rulesDirty = dirtyPaths.value.some((path) => {
			return path === rulesBlocksPath.value || path === rulesTypstPath.value;
		});
		if (!rulesDirty) {
			return null;
		}
		return INVALID_TYPST_RULES_SAVE_MESSAGE;
	});
	const saveDisabledReason = computed(() => {
		if (saving.value) {
			return SAVING_HINT;
		}
		if (saveBlockedReason.value) {
			return saveBlockedReason.value;
		}
		if (!canSaveRemote.value) {
			return SAMPLE_LOCAL_ONLY_SAVE_HINT;
		}
		if (remoteUnreachable.value && !staleSaveConfirmed.value) {
			return STALE_REMOTE_SAVE_HINT;
		}
		if (!isDirty.value) {
			return CLEAN_SAVE_HINT;
		}
		return null;
	});

	const previewMarkdown = computed(() => {
		if (activeKind.value === 'markdown' && activeFile.value) {
			return activeFile.value.content;
		}
		return files.value[entryMarkdown.value]?.content ?? '';
	});

	const composedTypst = computed(() => {
		const program = ruleProgramState.value.program;
		if (!program) {
			return {
				typst: '',
				bodyTypst: '',
				rulesTypst: files.value[rulesTypstPath.value]?.content ?? '',
				diagnostics: [ruleProgramState.value.error ?? INVALID_TYPST_RULES_SAVE_MESSAGE],
				title: 'Untitled',
			};
		}
		return composeTypstDocument({
			markdown: previewMarkdown.value,
			program,
		});
	});

	function rememberToken(key: string, tokenRef: { value: string }, token: string): void {
		tokenRef.value = token;
		if (token) {
			sessionStorage.setItem(key, token);
		}
		else {
			sessionStorage.removeItem(key);
		}
	}

	function gitlabTokenFor(origin: string): string {
		return gitlabTokenForOrigin(gitlabTokens.value, origin);
	}

	const gitlabToken = computed(() => {
		if (source.value.kind !== 'gitlab') {
			return '';
		}
		return gitlabTokenFor(source.value.gitlab.origin);
	});

	function persistGitlabTokens(): void {
		sessionStorage.setItem(GITLAB_TOKENS_STORAGE_KEY, serializeGitlabTokenMap(gitlabTokens.value));
		sessionStorage.removeItem(LEGACY_GITLAB_TOKEN_STORAGE_KEY);
	}

	function rememberGitlabToken(origin: string, token: string): void {
		gitlabTokens.value = upsertGitlabToken(gitlabTokens.value, origin, token);
		persistGitlabTokens();
	}

	function rememberRemote(next: WorkspaceSource): void {
		if (next.kind !== 'github' && next.kind !== 'gitlab') {
			return;
		}
		localStorage.setItem(REMOTE_REF_KEY, JSON.stringify(next));
		if (next.kind === 'github') {
			localStorage.setItem(GITHUB_REF_KEY, JSON.stringify(next.github));
		}
	}

	function snapshotCurrent(): CachedWorkspace | null {
		if (Object.keys(files.value).length === 0) {
			return null;
		}
		return {
			source: source.value,
			title: title.value,
			files: Object.values(files.value).map((file) => ({
				path: file.path,
				content: file.content,
				sha: file.sha,
			})),
			dirtyPaths: [...dirtyPaths.value],
			activePath: activePath.value,
			markdownDir: markdownDir.value,
			rulesBlocksPath: rulesBlocksPath.value,
			rulesTypstPath: rulesTypstPath.value,
			entryMarkdown: entryMarkdown.value,
			updatedAt: Date.now(),
		};
	}

	function persistLocalWorkspace(): void {
		if (persistTimer) {
			clearTimeout(persistTimer);
			persistTimer = null;
		}
		const snapshot = snapshotCurrent();
		if (!snapshot) {
			return;
		}
		cachedWorkspaces.value = upsertCachedWorkspace(cachedWorkspaces.value, snapshot);
		try {
			localStorage.setItem(CACHE_KEY, JSON.stringify(cachedWorkspaces.value));
			cacheWarning.value = null;
		}
		catch {
			cacheWarning.value = 'Browser storage is full. Local copies of other workspaces may not update.';
		}
	}

	function schedulePersist(): void {
		if (persistTimer) {
			clearTimeout(persistTimer);
		}
		persistTimer = setTimeout(() => {
			persistLocalWorkspace();
		}, PERSIST_DELAY_MS);
	}

	function applyCached(cached: CachedWorkspace): void {
		const next: Record<string, WorkspaceFile> = {};
		for (const file of cached.files) {
			next[file.path] = {
				path: file.path,
				content: file.content,
				sha: file.sha,
			};
		}
		files.value = next;
		source.value = cached.source;
		title.value = cached.title;
		markdownDir.value = cached.markdownDir;
		rulesBlocksPath.value = cached.rulesBlocksPath;
		rulesTypstPath.value = cached.rulesTypstPath;
		entryMarkdown.value = cached.entryMarkdown;
		dirtyPaths.value = [...cached.dirtyPaths];
		activePath.value = cached.activePath && cached.activePath in next
			? cached.activePath
			: cached.entryMarkdown in next
				? cached.entryMarkdown
				: Object.keys(next)[0] ?? null;
		rememberRemote(cached.source);
	}

	function applyMerged(loaded: LoadedWorkspace, local: CachedWorkspace | undefined): void {
		const merged = local
			? mergeRemoteIntoLocal(local, loaded.files)
			: { files: loaded.files, dirtyPaths: [] as string[] };
		const next: Record<string, WorkspaceFile> = {};
		for (const file of merged.files) {
			next[file.path] = file;
		}
		files.value = next;
		source.value = loaded.source;
		title.value = loaded.manifest.title;
		markdownDir.value = loaded.manifest.markdownDir;
		rulesBlocksPath.value = loaded.manifest.rulesBlocks;
		rulesTypstPath.value = loaded.manifest.rulesTypst;
		entryMarkdown.value = loaded.manifest.entryMarkdown;
		dirtyPaths.value = merged.dirtyPaths;
		const preferred = local?.activePath;
		activePath.value = preferred && preferred in next
			? preferred
			: loaded.manifest.entryMarkdown in next
				? loaded.manifest.entryMarkdown
				: loaded.manifest.rulesBlocks;
		loadError.value = null;
		remoteUnreachable.value = false;
		staleSaveConfirmed.value = false;
		rememberRemote(loaded.source);
		persistLocalWorkspace();
		queueHostedRecentSync();
	}

	async function loadSample(): Promise<void> {
		persistLocalWorkspace();
		const generation = beginOpen();
		loading.value = true;
		try {
			const loaded = loadSampleWorkspace();
			if (!isCurrentOpen(generation)) {
				return;
			}
			const cached = findCachedWorkspace(cachedWorkspaces.value, { kind: 'sample' });
			applyMerged(loaded, cached);
		}
		catch(error) {
			if (!isCurrentOpen(generation)) {
				return;
			}
			loadError.value = error instanceof Error ? error.message : String(error);
		}
		finally {
			if (isCurrentOpen(generation)) {
				loading.value = false;
			}
		}
	}

	async function loadGithub(github: GithubWorkspaceRef, token = githubToken.value): Promise<void> {
		await openRemote({ kind: 'github', github }, token);
	}

	async function loadGitlab(gitlab: GitlabWorkspaceRef, token?: string): Promise<void> {
		const normalized = {
			...gitlab,
			origin: normalizeGitlabOrigin(gitlab.origin),
			projectPath: gitlab.projectPath.replace(/^\/+|\/+$/g, ''),
		};
		if (normalized.projectPath.length === 0) {
			throw new Error('GitLab project path is required (group/sub/project).');
		}
		await openRemote({ kind: 'gitlab', gitlab: normalized }, token ?? gitlabTokenFor(normalized.origin));
	}

	function gitlabRemoteOptions(token?: string) {
		return {
			hosted: gitlabHosted.value,
			bindings: gitlabBindings.value,
			token,
			baseUrl: import.meta.env.VITE_GITLAB_API_BASE_URL,
		};
	}

	function githubRemoteOptions(token?: string) {
		return {
			hosted: gitlabHosted.value,
			token,
			baseUrl: import.meta.env.VITE_GITHUB_API_BASE_URL,
		};
	}

	function classifyRemoteError(error: unknown, kind: 'github' | 'gitlab'): string {
		return messageForStudioError(error, kind);
	}

	async function openRemote(next: Extract<WorkspaceSource, { kind: 'github' } | { kind: 'gitlab' }>, token: string): Promise<void> {
		persistLocalWorkspace();
		const generation = beginOpen();
		if (next.kind === 'github') {
			rememberToken(GITHUB_TOKEN_KEY, githubToken, token);
		}
		else if (!gitlabHosted.value) {
			rememberGitlabToken(next.gitlab.origin, token);
		}
		const cached = findCachedWorkspace(cachedWorkspaces.value, next);
		if (cached) {
			applyCached(cached);
		}
		loading.value = true;
		try {
			const loaded = next.kind === 'github'
				? await loadGithubWorkspace({
						github: next.github,
						remote: createGithubWorkspaceRemote(githubRemoteOptions(token)),
						token,
						baseUrl: import.meta.env.VITE_GITHUB_API_BASE_URL,
					})
				: await loadGitlabWorkspace({
						gitlab: next.gitlab,
						remote: createGitlabWorkspaceRemote(next.gitlab.origin, gitlabRemoteOptions(token)),
						token,
						baseUrl: import.meta.env.VITE_GITLAB_API_BASE_URL,
					});
			if (!isCurrentOpen(generation)) {
				return;
			}
			const local = localSnapshotForRefresh(next, snapshotCurrent(), cached);
			applyMerged(loaded, local);
		}
		catch(error) {
			if (!isCurrentOpen(generation)) {
				return;
			}
			const detail = classifyRemoteError(error, next.kind);
			if (cached) {
				remoteUnreachable.value = true;
				staleSaveConfirmed.value = false;
				loadError.value = `${detail} Showing your local copy; Save when the host is reachable.`;
				queueHostedRecentSync();
				return;
			}
			loadError.value = detail;
			throw error;
		}
		finally {
			if (isCurrentOpen(generation)) {
				loading.value = false;
			}
		}
	}

	async function openWorkspaceLink(link: WorkspaceLink, token?: string): Promise<void> {
		if (link.source.kind === 'gitlab') {
			await loadGitlab(link.source.gitlab, token);
		}
		else {
			await loadGithub(link.source.github, token ?? githubToken.value);
		}
		if (link.file) {
			selectFile(link.file);
		}
	}

	async function openCachedWorkspace(cached: CachedWorkspace): Promise<void> {
		if (workspaceCacheKey(source.value) === workspaceCacheKey(cached.source) && Object.keys(files.value).length > 0) {
			return;
		}
		if (cached.source.kind === 'sample') {
			await loadSample();
			return;
		}
		await openWorkspaceLink({ source: cached.source });
	}

	async function openMenuEntry(entry: WorkspaceMenuEntry, token?: string): Promise<void> {
		if (entry.source.kind === 'sample') {
			await loadSample();
			return;
		}
		await openWorkspaceLink({
			source: entry.source,
			file: fileForRemoteOpen(entry.source, entry.lastFilePath),
		}, token);
	}

	async function openMenuEntryGuarded(
		entry: WorkspaceMenuEntry,
		prompt: () => Promise<UnsavedLeaveChoice>,
		token?: string,
	): Promise<boolean> {
		const allowed = await confirmUnsavedLeave({
			isDirty: isDirty.value,
			sameWorkspace: workspaceCacheKey(source.value) === entry.key,
			prompt,
			save: async() => {
				await saveRemote();
			},
		});
		if (!allowed) {
			return false;
		}
		await openMenuEntry(entry, token);
		return true;
	}

	async function openWorkspaceLinkGuarded(
		link: WorkspaceLink,
		prompt: () => Promise<UnsavedLeaveChoice>,
		token?: string,
	): Promise<boolean> {
		const allowed = await confirmUnsavedLeave({
			isDirty: isDirty.value,
			sameWorkspace: workspaceCacheKey(source.value) === workspaceCacheKey(link.source),
			prompt,
			save: async() => {
				await saveRemote();
			},
		});
		if (!allowed) {
			return false;
		}
		await openWorkspaceLink(link, token);
		return true;
	}

	async function loadSampleGuarded(
		prompt: () => Promise<UnsavedLeaveChoice>,
	): Promise<boolean> {
		const allowed = await confirmUnsavedLeave({
			isDirty: isDirty.value,
			sameWorkspace: source.value.kind === 'sample',
			prompt,
			save: async() => {
				await saveRemote();
			},
		});
		if (!allowed) {
			return false;
		}
		await loadSample();
		return true;
	}

	async function retryRemoteWorkspace(): Promise<void> {
		if (source.value.kind === 'github') {
			await loadGithub(source.value.github);
			return;
		}
		if (source.value.kind === 'gitlab') {
			await loadGitlab(source.value.gitlab);
		}
	}

	function allowStaleSave(): void {
		staleSaveConfirmed.value = true;
	}

	async function openRecent(recent: WorkspaceRecentRecord, token?: string): Promise<void> {
		await openWorkspaceLink({
			source: recent.source,
			file: fileForRemoteOpen(recent.source, recent.lastFilePath),
		}, token);
	}

	function fileForRemoteOpen(
		source: Extract<WorkspaceSource, { kind: 'github' } | { kind: 'gitlab' }>,
		fallback?: string,
	): string | undefined {
		const cached = findCachedWorkspace(cachedWorkspaces.value, source);
		if (cached?.activePath) {
			return undefined;
		}
		return preferredRecentFile({ fallback });
	}

	function enableHostedGitlab(
		bindings: readonly GitlabConnectorBinding[] = resolveGitlabConnectorBindings(),
	): void {
		gitlabHosted.value = true;
		gitlabBindings.value = [...bindings];
	}

	function refreshGitlabConnectors(
		bindings: readonly GitlabConnectorBinding[] = resolveGitlabConnectorBindings(),
	): void {
		gitlabBindings.value = [...bindings];
	}

	function hasGitlabConnector(origin: string): boolean {
		return Boolean(findGitlabConnectorBinding(gitlabBindings.value, origin));
	}

	async function enableHostedRecents(port: WorkspaceRecentsPort): Promise<void> {
		recentsHosted.value = true;
		recentsPort = port;
		try {
			hostedRecents.value = await port.list();
			recentsError.value = null;
		}
		catch(error) {
			hostedRecents.value = [];
			recentsError.value = error instanceof Error ? error.message : String(error);
		}
	}

	function queueHostedRecentSync(): void {
		void syncHostedRecent();
	}

	async function syncHostedRecent(): Promise<void> {
		if (!recentsHosted.value) {
			return;
		}
		const remote = toRemoteWorkspaceSource(source.value);
		if (!remote) {
			return;
		}
		try {
			const saved = await recentsPort.upsert(workspaceRecentFromSource({
				source: remote,
				title: title.value,
				lastFilePath: activePath.value,
			}));
			const key = workspaceSourceKey(remote);
			hostedRecents.value = [
				saved,
				...hostedRecents.value.filter((item) => workspaceSourceKey(item.source) !== key),
			];
			recentsError.value = null;
		}
		catch(error) {
			recentsError.value = error instanceof Error ? error.message : String(error);
		}
	}

	function selectFile(path: string): void {
		if (files.value[path]) {
			activePath.value = path;
			schedulePersist();
		}
	}

	function updateFile(path: string, content: string): void {
		const current = files.value[path];
		if (!current || current.content === content) {
			return;
		}
		files.value = {
			...files.value,
			[path]: { ...current, content },
		};
		if (!dirtyPaths.value.includes(path)) {
			dirtyPaths.value = [...dirtyPaths.value, path];
		}
		schedulePersist();
	}

	function upsertFile(path: string, content: string): void {
		const current = files.value[path];
		if (current) {
			updateFile(path, content);
			return;
		}
		files.value = {
			...files.value,
			[path]: { path, content },
		};
		if (!dirtyPaths.value.includes(path)) {
			dirtyPaths.value = [...dirtyPaths.value, path];
		}
		schedulePersist();
	}

	function updateRuleProgram(program: TypstRuleProgram, options: { force?: boolean } = {}): void {
		if (ruleProgramState.value.error && !options.force) {
			return;
		}
		upsertFile(rulesBlocksPath.value, `${JSON.stringify(program, null, '\t')}\n`);
		const generated = generateTypstFromProgram(program);
		upsertFile(rulesTypstPath.value, generated.source);
	}

	function updateRulesSource(raw: string): void {
		upsertFile(rulesBlocksPath.value, raw);
		const resolved = resolveTypstRuleProgram(raw);
		if (resolved.program) {
			upsertFile(rulesTypstPath.value, generateTypstFromProgram(resolved.program).source);
		}
	}

	function resetRuleProgramToDefault(): void {
		updateRuleProgram(createDefaultTypstRuleProgram(), { force: true });
	}

	/** Writes the default program when Save would otherwise publish empty rules JSON. */
	function persistDefaultRulesIfSourceEmpty(): void {
		if (!dirtyPaths.value.includes(rulesBlocksPath.value)) {
			return;
		}
		const resolved = ruleProgramState.value;
		if (!resolved.usedDefault || !resolved.program) {
			return;
		}
		updateRuleProgram(resolved.program, { force: true });
	}

	async function saveRemote(): Promise<number> {
		if (source.value.kind === 'sample') {
			throw new Error('The bundled sample is local-only. Connect a GitHub or GitLab repo to publish.');
		}
		if (saveBlockedReason.value) {
			throw new Error(saveBlockedReason.value);
		}
		persistDefaultRulesIfSourceEmpty();
		saving.value = true;
		try {
			const count = source.value.kind === 'gitlab'
				? await saveGitlabFiles(source.value.gitlab)
				: await saveGithubFiles(source.value.github);
			persistLocalWorkspace();
			return count;
		}
		finally {
			saving.value = false;
		}
	}

	async function saveGithubFiles(github: GithubWorkspaceRef): Promise<number> {
		return applyRemoteWriteResult(await writeDirtyWorkspaceFiles({
			remote: createGithubWorkspaceRemote(githubRemoteOptions(githubToken.value)),
			ref: github,
			rootPath: github.rootPath,
			files: files.value,
			dirtyPaths: dirtyPaths.value,
			branch: github.ref,
		}));
	}

	async function saveGitlabFiles(gitlab: GitlabWorkspaceRef): Promise<number> {
		return applyRemoteWriteResult(await writeDirtyWorkspaceFiles({
			remote: createGitlabWorkspaceRemote(gitlab.origin, gitlabRemoteOptions(gitlabTokenFor(gitlab.origin))),
			ref: gitlab,
			rootPath: gitlab.rootPath,
			files: files.value,
			dirtyPaths: dirtyPaths.value,
			branch: gitlab.ref,
		}));
	}

	function applyRemoteWriteResult(result: {
		count: number;
		files: Record<string, WorkspaceFile>;
		writtenPaths: string[];
		skippedPaths?: string[];
	}): number {
		files.value = result.files;
		const cleared = new Set([
			...result.writtenPaths,
			...(result.skippedPaths ?? []),
		]);
		dirtyPaths.value = dirtyPaths.value.filter((path) => !cleared.has(path));
		return result.count;
	}

	function readStoredRemote(): WorkspaceSource | null {
		const remoteRaw = localStorage.getItem(REMOTE_REF_KEY);
		if (remoteRaw) {
			try {
				const parsed = JSON.parse(remoteRaw) as WorkspaceSource;
				if (parsed.kind === 'github' || parsed.kind === 'gitlab') {
					return parsed;
				}
			}
			catch {
				// Fall through to the older GitHub-only key.
			}
		}
		const githubRaw = localStorage.getItem(GITHUB_REF_KEY);
		if (!githubRaw) {
			return null;
		}
		try {
			return { kind: 'github', github: JSON.parse(githubRaw) as GithubWorkspaceRef };
		}
		catch {
			return null;
		}
	}

	return {
		source,
		title,
		files,
		fileList,
		markdownFiles,
		dirtyPaths,
		activePath,
		activeFile,
		activeKind,
		loadError,
		cacheWarning,
		remoteUnreachable,
		staleSaveConfirmed,
		recentsError,
		loading,
		saving,
		githubToken,
		gitlabToken,
		gitlabTokenFor,
		cachedWorkspaces,
		hostedRecents,
		menuEntries,
		sourceLabel,
		shareLink,
		isDirty,
		canSaveRemote,
		canPublishSave,
		remoteHostLabel,
		saveDisabledReason,
		ruleProgram,
		ruleProgramState,
		saveBlockedReason,
		previewMarkdown,
		composedTypst,
		rulesBlocksPath,
		rulesTypstPath,
		loadSample,
		loadGithub,
		loadGitlab,
		openWorkspaceLink,
		openCachedWorkspace,
		openMenuEntry,
		openMenuEntryGuarded,
		openWorkspaceLinkGuarded,
		loadSampleGuarded,
		retryRemoteWorkspace,
		allowStaleSave,
		openRecent,
		enableHostedRecents,
		enableHostedGitlab,
		refreshGitlabConnectors,
		hasGitlabConnector,
		selectFile,
		updateFile,
		updateRuleProgram,
		updateRulesSource,
		resetRuleProgramToDefault,
		saveRemote,
		persistLocalWorkspace,
		readStoredRemote,
	};
});
