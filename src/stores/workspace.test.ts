import type { LoadedWorkspace } from '@/domain/workspace-model.ts';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRecentsPort } from '@/adapters/dataverse-recents.ts';
import { loadGithubWorkspace } from '@/adapters/github-workspace.ts';
import { loadGitlabWorkspace } from '@/adapters/gitlab-workspace.ts';
import { writeDirtyWorkspaceFiles } from '@/adapters/workspace-remote.ts';
import { GITLAB_TOKENS_STORAGE_KEY } from '@/domain/gitlab-credentials.ts';
import {
	createDefaultTypstRuleProgram,
	INVALID_TYPST_RULES_SAVE_MESSAGE,
} from '@/domain/typst-rule-program.ts';
import {
	SAMPLE_LOCAL_ONLY_SAVE_HINT,
	STALE_REMOTE_SAVE_HINT,
} from '@/domain/unsaved-workspace.ts';
import { workspaceCacheKey } from '@/domain/workspace-cache.ts';
import { useWorkspaceStore } from '@/stores/workspace.ts';

vi.mock('@/adapters/github-workspace.ts', () => ({
	loadGithubWorkspace: vi.fn(),
}));

vi.mock('@/adapters/gitlab-workspace.ts', () => ({
	loadGitlabWorkspace: vi.fn(),
}));

vi.mock('@/adapters/workspace-remote.ts', async(importOriginal) => {
	const actual = await importOriginal<typeof import('@/adapters/workspace-remote.ts')>();
	return {
		...actual,
		writeDirtyWorkspaceFiles: vi.fn(async(input: {
			dirtyPaths: readonly string[];
			files: Record<string, { path: string } | undefined>;
		}) => {
			const writtenPaths = input.dirtyPaths.filter((path) => Boolean(input.files[path]));
			return {
				count: writtenPaths.length,
				files: input.files,
				writtenPaths,
				skippedPaths: input.dirtyPaths.filter((path) => !input.files[path]),
			};
		}),
	};
});

const mockedLoadGithub = vi.mocked(loadGithubWorkspace);
const mockedLoadGitlab = vi.mocked(loadGitlabWorkspace);
const mockedWriteDirty = vi.mocked(writeDirtyWorkspaceFiles);

function createDeferred<T>(): {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (reason?: unknown) => void;
} {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function githubLoaded(
	repo: string,
	markdown: string,
	rulesJson = '{}\n',
	rulesTypst = '',
): LoadedWorkspace {
	return {
		source: {
			kind: 'github',
			github: { owner: 'acme', repo, ref: 'main', rootPath: 'workspace' },
		},
		manifest: {
			title: repo,
			markdownDir: 'docs',
			typstDir: 'typst',
			entryMarkdown: 'docs/a.md',
			rulesBlocks: 'typst/rules.blocks.json',
			rulesTypst: 'typst/rules.typ',
		},
		files: [
			{ path: 'docs/a.md', content: markdown, sha: `${repo}-md` },
			{ path: 'typst/rules.blocks.json', content: rulesJson, sha: `${repo}-blocks` },
			{ path: 'typst/rules.typ', content: rulesTypst, sha: `${repo}-typ` },
		],
	};
}

function gitlabLoaded(markdown: string): LoadedWorkspace {
	return {
		source: {
			kind: 'gitlab',
			gitlab: {
				origin: 'https://gitlab.example.com',
				projectPath: 'pub/handbook',
				ref: 'main',
				rootPath: 'workspace',
			},
		},
		manifest: {
			title: 'Handbook',
			markdownDir: 'docs',
			typstDir: 'typst',
			entryMarkdown: 'docs/a.md',
			rulesBlocks: 'typst/rules.blocks.json',
			rulesTypst: 'typst/rules.typ',
		},
		files: [
			{ path: 'docs/a.md', content: markdown, sha: 'gl-md' },
			{ path: 'typst/rules.blocks.json', content: '{}\n', sha: 'gl-blocks' },
			{ path: 'typst/rules.typ', content: '', sha: 'gl-typ' },
		],
	};
}

describe('workspace store remotes', () => {
	beforeEach(() => {
		localStorage.clear();
		sessionStorage.clear();
		setActivePinia(createPinia());
		mockedLoadGithub.mockReset();
		mockedLoadGitlab.mockReset();
		mockedWriteDirty.mockClear();
	});

	it('ignores a slower earlier hop after a newer workspace opens', async() => {
		const older = createDeferred<LoadedWorkspace>();
		const newer = createDeferred<LoadedWorkspace>();
		mockedLoadGithub
			.mockImplementationOnce(async() => older.promise)
			.mockImplementationOnce(async() => newer.promise);

		const store = useWorkspaceStore();
		const first = store.loadGithub({ owner: 'acme', repo: 'older', ref: 'main', rootPath: 'workspace' });
		const second = store.loadGithub({ owner: 'acme', repo: 'newer', ref: 'main', rootPath: 'workspace' });

		newer.resolve(githubLoaded('newer', '# Newer'));
		await second;
		older.resolve(githubLoaded('older', '# Older'));
		await first;

		expect(store.source).toEqual({
			kind: 'github',
			github: { owner: 'acme', repo: 'newer', ref: 'main', rootPath: 'workspace' },
		});
		expect(store.files['docs/a.md']?.content).toBe('# Newer');
		expect(store.loading).toBe(false);
	});

	it('keeps edits made after the cached snapshot while a refresh is in flight', async() => {
		mockedLoadGithub.mockResolvedValueOnce(githubLoaded('handbook', '# Remote'));
		const store = useWorkspaceStore();
		await store.loadGithub({ owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' });
		store.updateFile('docs/a.md', '# Cached edit');
		store.persistLocalWorkspace();

		const refresh = createDeferred<LoadedWorkspace>();
		mockedLoadGithub.mockImplementationOnce(async() => refresh.promise);
		const opening = store.loadGithub({ owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' });
		store.updateFile('docs/a.md', '# Live during refresh');
		refresh.resolve(githubLoaded('handbook', '# Newer remote'));
		await opening;

		expect(store.files['docs/a.md']?.content).toBe('# Live during refresh');
		expect(store.dirtyPaths).toEqual(['docs/a.md']);
	});

	it('does not let a late remote refresh overwrite the bundled sample', async() => {
		const remote = createDeferred<LoadedWorkspace>();
		mockedLoadGithub.mockImplementationOnce(async() => remote.promise);
		const store = useWorkspaceStore();
		const opening = store.loadGithub({ owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' });
		await store.loadSample();
		remote.resolve(githubLoaded('handbook', '# Too late'));
		await opening;

		expect(store.source).toEqual({ kind: 'sample' });
		expect(store.shareLink).toBeNull();
		expect(store.files['docs/a.md']?.content).not.toBe('# Too late');
		expect(store.saveDisabledReason).toBe(SAMPLE_LOCAL_ONLY_SAVE_HINT);
	});

	it('removes a cleared GitLab token so later Save cannot reuse it', async() => {
		mockedLoadGitlab.mockResolvedValue(gitlabLoaded('# Remote'));
		const store = useWorkspaceStore();
		const gitlab = {
			origin: 'https://gitlab.example.com',
			projectPath: 'pub/handbook',
			ref: 'main',
			rootPath: 'workspace',
		};

		await store.loadGitlab(gitlab, 'glpat-old');
		expect(store.gitlabTokenFor(gitlab.origin)).toBe('glpat-old');
		expect(sessionStorage.getItem(GITLAB_TOKENS_STORAGE_KEY)).toContain('glpat-old');

		await store.loadGitlab(gitlab, '');
		expect(store.gitlabTokenFor(gitlab.origin)).toBe('');
		expect(sessionStorage.getItem(GITLAB_TOKENS_STORAGE_KEY)).not.toContain('glpat-old');
	});

	it('upserts a Dataverse recent after a successful hosted remote open', async() => {
		mockedLoadGithub.mockResolvedValueOnce(githubLoaded('handbook', '# Remote'));
		const store = useWorkspaceStore();
		await store.enableHostedRecents(createMemoryRecentsPort());
		await store.loadGithub({ owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' });
		await vi.waitFor(() => {
			expect(store.hostedRecents).toHaveLength(1);
		});
		expect(store.hostedRecents[0]?.title).toBe('handbook');
		expect(store.menuEntries[0]?.kind).toBe('github');
		expect(store.menuEntries[0]?.dirtyCount).toBe(0);
	});

	it('keeps the local active file when reopening a hosted recent', async() => {
		const handbook = { owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' };
		mockedLoadGithub
			.mockResolvedValueOnce(githubLoaded('handbook', '# Remote'))
			.mockResolvedValueOnce(githubLoaded('other', '# Other'))
			.mockResolvedValueOnce(githubLoaded('handbook', '# Remote'));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		store.selectFile('typst/rules.blocks.json');
		store.persistLocalWorkspace();
		await store.loadGithub({ owner: 'acme', repo: 'other', ref: 'main', rootPath: 'workspace' });
		await store.openRecent({
			title: 'handbook',
			source: { kind: 'github', github: handbook },
			lastFilePath: 'docs/a.md',
			lastOpenedAt: 1,
		});
		expect(store.source).toEqual({ kind: 'github', github: handbook });
		expect(store.activePath).toBe('typst/rules.blocks.json');
	});

	it('throws hosted GitHub and missing-connector errors before calling loaders', async() => {
		const store = useWorkspaceStore();
		store.enableHostedGitlab([]);
		await expect(store.loadGithub({
			owner: 'acme',
			repo: 'handbook',
			ref: 'main',
			rootPath: 'workspace',
		})).rejects.toThrow(/not available in the Code App/);
		expect(mockedLoadGithub).not.toHaveBeenCalled();

		await expect(store.loadGitlab({
			origin: 'https://gitlab.example.com',
			projectPath: 'pub/handbook',
			ref: 'main',
			rootPath: 'workspace',
		})).rejects.toThrow(/not connected for gitlab.example.com/);
		expect(mockedLoadGitlab).not.toHaveBeenCalled();
	});

	it('shows a cached dirty draft when hosted GitHub is unavailable', async() => {
		const handbook = { owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' };
		mockedLoadGithub.mockResolvedValueOnce(githubLoaded('handbook', '# Remote'));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		store.updateFile('docs/a.md', '# Dirty GitHub draft');
		store.persistLocalWorkspace();
		await store.loadSample();
		expect(store.files['docs/a.md']?.content).not.toBe('# Dirty GitHub draft');

		store.enableHostedGitlab([]);
		await store.loadGithub(handbook);

		expect(mockedLoadGithub).toHaveBeenCalledTimes(1);
		expect(store.files['docs/a.md']?.content).toBe('# Dirty GitHub draft');
		expect(store.dirtyPaths).toEqual(['docs/a.md']);
		expect(store.loadError).toMatch(/not available in the Code App/);
		expect(store.loadError).toMatch(/Showing your local copy/);
		expect(store.remoteUnreachable).toBe(true);
		expect(store.canPublishSave).toBe(false);
		expect(store.saveDisabledReason).toBe(STALE_REMOTE_SAVE_HINT);
		store.allowStaleSave();
		expect(store.canPublishSave).toBe(true);
		expect(store.saveDisabledReason).toBeNull();
	});

	it('shows a cached dirty draft when the GitLab connector is missing', async() => {
		const gitlab = {
			origin: 'https://gitlab.example.com',
			projectPath: 'pub/handbook',
			ref: 'main',
			rootPath: 'workspace',
		};
		mockedLoadGitlab.mockResolvedValueOnce(gitlabLoaded('# Remote'));
		const store = useWorkspaceStore();
		await store.loadGitlab(gitlab, 'glpat-old');
		store.updateFile('docs/a.md', '# Dirty GitLab draft');
		store.persistLocalWorkspace();
		await store.loadSample();
		expect(store.files['docs/a.md']?.content).not.toBe('# Dirty GitLab draft');

		store.enableHostedGitlab([]);
		await store.loadGitlab(gitlab);

		expect(mockedLoadGitlab).toHaveBeenCalledTimes(1);
		expect(store.files['docs/a.md']?.content).toBe('# Dirty GitLab draft');
		expect(store.dirtyPaths).toEqual(['docs/a.md']);
		expect(store.loadError).toMatch(/not connected for gitlab.example.com/);
		expect(store.loadError).toMatch(/Showing your local copy/);
		expect(store.remoteUnreachable).toBe(true);
		expect(store.canPublishSave).toBe(false);
	});

	it('does not remember a GitLab PAT when hosted connectors are enabled', async() => {
		mockedLoadGitlab.mockResolvedValue(gitlabLoaded('# Remote'));
		const store = useWorkspaceStore();
		store.enableHostedGitlab([{
			originHost: 'gitlab.example.com',
			client: {
				ListTree: vi.fn(),
				GetFile: vi.fn(),
				PutFile: vi.fn(),
				PostFile: vi.fn(),
			},
		}]);
		await store.loadGitlab({
			origin: 'https://gitlab.example.com',
			projectPath: 'pub/handbook',
			ref: 'main',
			rootPath: 'workspace',
		}, 'glpat-secret');
		expect(store.gitlabTokenFor('https://gitlab.example.com')).toBe('');
		expect(sessionStorage.getItem(GITLAB_TOKENS_STORAGE_KEY)).toBeNull();
		expect(store.hasGitlabConnector('https://gitlab.example.com')).toBe(true);
		store.refreshGitlabConnectors([]);
		expect(store.hasGitlabConnector('https://gitlab.example.com')).toBe(false);
	});
});

describe('workspace store typst rules', () => {
	const handbook = { owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' };
	const brokenRules = '{not json';
	const defaultRulesJson = `${JSON.stringify(createDefaultTypstRuleProgram(), null, '\t')}\n`;

	beforeEach(() => {
		localStorage.clear();
		sessionStorage.clear();
		setActivePinia(createPinia());
		mockedLoadGithub.mockReset();
		mockedWriteDirty.mockClear();
	});

	it('keeps malformed rules JSON visible and does not dirty the workspace', async() => {
		mockedLoadGithub.mockResolvedValueOnce(githubLoaded('handbook', '# Remote', brokenRules));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		expect(store.ruleProgramState.program).toBeNull();
		expect(store.ruleProgramState.usedDefault).toBe(false);
		expect(store.ruleProgramState.error).toMatch(/not valid JSON/);
		expect(store.dirtyPaths).toEqual([]);
		expect(store.files['typst/rules.blocks.json']?.content).toBe(brokenRules);
		expect(store.composedTypst.typst).toBe('');
		expect(store.composedTypst.diagnostics[0]).toMatch(/not valid JSON/);
		store.updateRuleProgram(createDefaultTypstRuleProgram());
		expect(store.files['typst/rules.blocks.json']?.content).toBe(brokenRules);
		expect(store.dirtyPaths).toEqual([]);
	});

	it('blocks Save while dirty rules are invalid and allows reset', async() => {
		mockedLoadGithub.mockResolvedValueOnce(githubLoaded('handbook', '# Remote', brokenRules));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		store.updateFile('docs/a.md', '# Edited');
		expect(store.saveBlockedReason).toBeNull();
		await expect(store.saveRemote()).resolves.toBeGreaterThan(0);

		store.updateRulesSource('{still broken');
		expect(store.saveBlockedReason).toBe(INVALID_TYPST_RULES_SAVE_MESSAGE);
		await expect(store.saveRemote()).rejects.toThrow(INVALID_TYPST_RULES_SAVE_MESSAGE);
		expect(mockedWriteDirty).toHaveBeenCalledTimes(1);

		store.resetRuleProgramToDefault();
		expect(store.ruleProgramState.error).toBeNull();
		expect(store.ruleProgramState.program).toEqual(createDefaultTypstRuleProgram());
		expect(store.files['typst/rules.blocks.json']?.content).toBe(defaultRulesJson);
		expect(store.files['typst/rules.typ']?.content).toContain('#set page');
		expect(store.dirtyPaths).toEqual(expect.arrayContaining([
			'typst/rules.blocks.json',
			'typst/rules.typ',
		]));
		expect(store.saveBlockedReason).toBeNull();
	});

	it('regenerates Typst and persists defaults when rules JSON is cleared', async() => {
		mockedLoadGithub.mockResolvedValueOnce(githubLoaded(
			'handbook',
			'# Remote',
			defaultRulesJson,
			'// stale committed rules',
		));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		store.updateRulesSource('   \n');
		expect(store.ruleProgramState.usedDefault).toBe(true);
		expect(store.ruleProgramState.error).toBeNull();
		expect(store.files['typst/rules.blocks.json']?.content).toBe('   \n');
		expect(store.files['typst/rules.typ']?.content).toContain('#set page');
		expect(store.dirtyPaths).toEqual(expect.arrayContaining([
			'typst/rules.blocks.json',
			'typst/rules.typ',
		]));
		expect(store.saveBlockedReason).toBeNull();

		await expect(store.saveRemote()).resolves.toBeGreaterThan(0);
		expect(store.files['typst/rules.blocks.json']?.content).toBe(defaultRulesJson);
		expect(store.files['typst/rules.typ']?.content).toContain('#set page');
		const written = mockedWriteDirty.mock.calls.at(-1)?.[0] as {
			files: Record<string, { content: string }>;
		};
		expect(written.files['typst/rules.blocks.json']?.content).toBe(defaultRulesJson);
		expect(written.files['typst/rules.typ']?.content).toContain('#set page');
	});
});

describe('workspace store unsaved guard', () => {
	const handbook = { owner: 'acme', repo: 'handbook', ref: 'main', rootPath: 'workspace' };
	const other = { owner: 'acme', repo: 'other', ref: 'main', rootPath: 'workspace' };

	function githubEntry(github: typeof handbook, title: string) {
		const source = { kind: 'github' as const, github };
		return {
			key: workspaceCacheKey(source),
			title,
			subtitle: '',
			kind: 'github' as const,
			source,
			dirtyCount: 0,
		};
	}

	beforeEach(() => {
		localStorage.clear();
		sessionStorage.clear();
		setActivePinia(createPinia());
		mockedLoadGithub.mockReset();
		mockedWriteDirty.mockClear();
	});

	it('does not open another workspace when the leave prompt is cancelled', async() => {
		mockedLoadGithub.mockResolvedValueOnce(githubLoaded('handbook', '# Remote'));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		store.updateFile('docs/a.md', '# Dirty');
		mockedLoadGithub.mockClear();
		const opened = await store.openMenuEntryGuarded(githubEntry(other, 'other'), async() => 'cancel');
		expect(opened).toBe(false);
		expect(mockedLoadGithub).not.toHaveBeenCalled();
		expect(store.source).toEqual({ kind: 'github', github: handbook });
		expect(store.files['docs/a.md']?.content).toBe('# Dirty');
	});

	it('saves then hops when the leave prompt returns save', async() => {
		mockedLoadGithub
			.mockResolvedValueOnce(githubLoaded('handbook', '# Remote'))
			.mockResolvedValueOnce(githubLoaded('other', '# Other'));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		store.updateFile('docs/a.md', '# Dirty');
		const opened = await store.openMenuEntryGuarded(githubEntry(other, 'other'), async() => 'save');
		expect(opened).toBe(true);
		expect(mockedWriteDirty).toHaveBeenCalledTimes(1);
		expect(store.source).toEqual({ kind: 'github', github: other });
		expect(store.files['docs/a.md']?.content).toBe('# Other');
	});

	it('discards without saving and hops when the prompt returns discard', async() => {
		mockedLoadGithub
			.mockResolvedValueOnce(githubLoaded('handbook', '# Remote'))
			.mockResolvedValueOnce(githubLoaded('other', '# Other'));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		store.updateFile('docs/a.md', '# Dirty');
		const opened = await store.openMenuEntryGuarded(githubEntry(other, 'other'), async() => 'discard');
		expect(opened).toBe(true);
		expect(mockedWriteDirty).not.toHaveBeenCalled();
		expect(store.source).toEqual({ kind: 'github', github: other });
	});

	it('skips the prompt when opening the same workspace', async() => {
		mockedLoadGithub.mockResolvedValue(githubLoaded('handbook', '# Remote'));
		const store = useWorkspaceStore();
		await store.loadGithub(handbook);
		store.updateFile('docs/a.md', '# Dirty');
		const prompt = vi.fn(async() => 'cancel' as const);
		const opened = await store.openMenuEntryGuarded(githubEntry(handbook, 'handbook'), prompt);
		expect(opened).toBe(true);
		expect(prompt).not.toHaveBeenCalled();
	});
});
