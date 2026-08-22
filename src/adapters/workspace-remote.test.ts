import type { WorkspaceRemote } from './workspace-remote.ts';
import { describe, expect, it } from 'vitest';
import { createDefaultManifest } from '@/domain/workspace-model.ts';
import {
	isProbablyBinaryWorkspacePath,
	loadWorkspaceFromRemote,
	MAX_WORKSPACE_FILES,
	REMOTE_READ_CONCURRENCY,
	writeDirtyWorkspaceFiles,
} from './workspace-remote.ts';

interface FakeRef {
	rootPath: string;
	branch: string;
}

function jsonManifest(title = 'Remote handbook'): string {
	return JSON.stringify(createDefaultManifest(title));
}

describe('workspace remote helpers', () => {
	it('skips binary paths', () => {
		expect(isProbablyBinaryWorkspacePath('docs/a.md')).toBe(false);
		expect(isProbablyBinaryWorkspacePath('typst/cover.png')).toBe(true);
	});

	it('loads a workspace through an injected remote', async() => {
		const remote: WorkspaceRemote<FakeRef> = {
			async listWorkspaceFiles() {
				return [
					{ path: 'workspace/workspace.json', sha: '1' },
					{ path: 'workspace/docs/a.md', sha: '2' },
					{ path: 'workspace/cover.png', sha: '3' },
				];
			},
			async readFile(_ref, path) {
				if (path.endsWith('workspace.json')) {
					return {
						path,
						sha: '1',
						content: jsonManifest(),
					};
				}
				return { path, sha: '2', content: '# Hello' };
			},
			async writeFile() {
				throw new Error('write should not run during load');
			},
		};
		const loaded = await loadWorkspaceFromRemote({
			remote,
			ref: { rootPath: 'workspace', branch: 'main' },
			rootPath: 'workspace',
			toSource: () => ({ kind: 'sample' }),
		});
		expect(loaded.manifest.title).toBe('Remote handbook');
		expect(loaded.files.map((file) => file.path).sort()).toEqual([
			'docs/a.md',
			'workspace.json',
		]);
	});

	it('rejects a remote tree that has no workspace.json', async() => {
		const remote: WorkspaceRemote<FakeRef> = {
			async listWorkspaceFiles() {
				return [{ path: 'workspace/docs/a.md', sha: '2' }];
			},
			async readFile(_ref, path) {
				return { path, sha: '2', content: '# Hello' };
			},
			async writeFile() {
				throw new Error('write should not run during load');
			},
		};
		await expect(loadWorkspaceFromRemote({
			remote,
			ref: { rootPath: 'workspace', branch: 'main' },
			rootPath: 'workspace',
			toSource: () => ({ kind: 'sample' }),
		})).rejects.toThrow(/workspace.json/);
	});

	it('rejects a workspace with more than 200 text files and still skips binaries', async() => {
		const reads: string[] = [];
		const remote: WorkspaceRemote<FakeRef> = {
			async listWorkspaceFiles() {
				return [
					...Array.from({ length: MAX_WORKSPACE_FILES + 1 }, (_, index) => ({
						path: `workspace/docs/${index}.md`,
						sha: String(index),
					})),
					{ path: 'workspace/cover.png', sha: 'bin' },
				];
			},
			async readFile(_ref, path) {
				reads.push(path);
				return { path, sha: '1', content: '# Hello' };
			},
			async writeFile() {
				throw new Error('write should not run during load');
			},
		};
		await expect(loadWorkspaceFromRemote({
			remote,
			ref: { rootPath: 'workspace', branch: 'main' },
			rootPath: 'workspace',
			toSource: () => ({ kind: 'sample' }),
		})).rejects.toThrow(/too large/);
		expect(reads).toEqual([]);
	});

	it('reads at most six files at once', async() => {
		let inFlight = 0;
		let maxInFlight = 0;
		const paths = [
			'workspace/workspace.json',
			...Array.from({ length: 11 }, (_, index) => `workspace/docs/${index}.md`),
		];
		const remote: WorkspaceRemote<FakeRef> = {
			async listWorkspaceFiles() {
				return paths.map((path, index) => ({ path, sha: String(index) }));
			},
			async readFile(_ref, path) {
				inFlight += 1;
				maxInFlight = Math.max(maxInFlight, inFlight);
				await new Promise((resolve) => {
					setTimeout(resolve, 15);
				});
				inFlight -= 1;
				if (path.endsWith('workspace.json')) {
					return { path, sha: '1', content: jsonManifest() };
				}
				return { path, sha: '2', content: '# Hello' };
			},
			async writeFile() {
				throw new Error('write should not run during load');
			},
		};
		await loadWorkspaceFromRemote({
			remote,
			ref: { rootPath: 'workspace', branch: 'main' },
			rootPath: 'workspace',
			toSource: () => ({ kind: 'sample' }),
		});
		expect(maxInFlight).toBe(REMOTE_READ_CONCURRENCY);
	});

	it('writes dirty files sequentially for a single-file fake remote', async() => {
		const writes: string[] = [];
		const remote: Pick<WorkspaceRemote<FakeRef>, 'writeFile'> = {
			async writeFile(_ref, input) {
				writes.push(input.path);
				return { path: input.path, sha: `sha-${input.path}` };
			},
		};
		const result = await writeDirtyWorkspaceFiles({
			remote,
			ref: { rootPath: 'workspace', branch: 'docs-review' },
			rootPath: 'workspace',
			files: {
				'docs/a.md': { path: 'docs/a.md', content: '# Edited', sha: 'old' },
			},
			dirtyPaths: ['docs/a.md'],
			branch: 'docs-review',
		});
		expect(writes).toEqual(['workspace/docs/a.md']);
		expect(result.count).toBe(1);
		expect(result.writtenPaths).toEqual(['docs/a.md']);
		expect(result.files['docs/a.md']?.sha).toBe('sha-workspace/docs/a.md');
	});

	it('sends one writeCommit for two dirty files and applies returned SHAs', async() => {
		const files = {
			'docs/a.md': { path: 'docs/a.md', content: '# Edited', sha: 'old-md' },
			'typst/rules.typ': { path: 'typst/rules.typ', content: '#set page', sha: 'old-typ' },
		};
		let commitCalls = 0;
		const remote: Pick<WorkspaceRemote<FakeRef>, 'writeFile' | 'writeCommit'> = {
			async writeFile() {
				throw new Error('writeFile should not run when writeCommit exists');
			},
			async writeCommit(_ref, input) {
				commitCalls += 1;
				expect(input.message).toBe('Update 2 files from Typst Doc Studio');
				expect(input.files.map((file) => file.path)).toEqual([
					'workspace/docs/a.md',
					'workspace/typst/rules.typ',
				]);
				return {
					commitSha: 'commit-1',
					files: [
						{ path: 'workspace/docs/a.md', sha: 'new-md' },
						{ path: 'workspace/typst/rules.typ', sha: 'new-typ' },
					],
				};
			},
		};
		const result = await writeDirtyWorkspaceFiles({
			remote,
			ref: { rootPath: 'workspace', branch: 'docs-review' },
			rootPath: 'workspace',
			files,
			dirtyPaths: ['docs/a.md', 'typst/rules.typ'],
			branch: 'docs-review',
		});
		expect(commitCalls).toBe(1);
		expect(result.count).toBe(2);
		expect(result.files['docs/a.md']?.sha).toBe('new-md');
		expect(result.files['typst/rules.typ']?.sha).toBe('new-typ');
		expect(files['docs/a.md']?.sha).toBe('old-md');
		expect(result.writtenPaths).toEqual(['docs/a.md', 'typst/rules.typ']);
	});

	it('leaves dirty SHAs unchanged when writeCommit throws', async() => {
		const files = {
			'docs/a.md': { path: 'docs/a.md', content: '# Edited', sha: 'old-md' },
			'typst/rules.typ': { path: 'typst/rules.typ', content: '#set page', sha: 'old-typ' },
		};
		const remote: Pick<WorkspaceRemote<FakeRef>, 'writeFile' | 'writeCommit'> = {
			async writeFile() {
				throw new Error('writeFile should not run');
			},
			async writeCommit() {
				throw new Error('GitLab API 409: conflict');
			},
		};
		await expect(writeDirtyWorkspaceFiles({
			remote,
			ref: { rootPath: 'workspace', branch: 'docs-review' },
			rootPath: 'workspace',
			files,
			dirtyPaths: ['docs/a.md', 'typst/rules.typ'],
			branch: 'docs-review',
		})).rejects.toThrow(/409/);
		expect(files['docs/a.md']?.sha).toBe('old-md');
		expect(files['typst/rules.typ']?.sha).toBe('old-typ');
	});

	it('skips missing dirty paths and does not count them', async() => {
		const remote: Pick<WorkspaceRemote<FakeRef>, 'writeFile' | 'writeCommit'> = {
			async writeFile() {
				throw new Error('writeFile should not run');
			},
			async writeCommit() {
				throw new Error('writeCommit should not run');
			},
		};
		const result = await writeDirtyWorkspaceFiles({
			remote,
			ref: { rootPath: 'workspace', branch: 'docs-review' },
			rootPath: 'workspace',
			files: {
				'docs/a.md': { path: 'docs/a.md', content: '# Hello', sha: 'old' },
			},
			dirtyPaths: ['docs/gone.md'],
			branch: 'docs-review',
		});
		expect(result.count).toBe(0);
		expect(result.writtenPaths).toEqual([]);
		expect(result.skippedPaths).toEqual(['docs/gone.md']);
	});

	it('rejects a file larger than 512 KiB', async() => {
		const remote: WorkspaceRemote<FakeRef> = {
			async listWorkspaceFiles() {
				return [
					{ path: 'workspace/workspace.json', sha: '1' },
					{ path: 'workspace/docs/huge.md', sha: '2' },
				];
			},
			async readFile(_ref, path) {
				if (path.endsWith('workspace.json')) {
					return { path, sha: '1', content: jsonManifest() };
				}
				return { path, sha: '2', content: 'a'.repeat(512 * 1024 + 1) };
			},
			async writeFile() {
				throw new Error('write should not run during load');
			},
		};
		await expect(loadWorkspaceFromRemote({
			remote,
			ref: { rootPath: 'workspace', branch: 'main' },
			rootPath: 'workspace',
			toSource: () => ({ kind: 'sample' }),
		})).rejects.toThrow(/docs\/huge\.md/);
	});

	it('rejects multi-file Save when writeCommit is missing', async() => {
		const remote: Pick<WorkspaceRemote<FakeRef>, 'writeFile'> = {
			async writeFile() {
				throw new Error('writeFile should not run for multi-file Save');
			},
		};
		await expect(writeDirtyWorkspaceFiles({
			remote,
			ref: { rootPath: 'workspace', branch: 'docs-review' },
			rootPath: 'workspace',
			files: {
				'docs/a.md': { path: 'docs/a.md', content: '# Edited', sha: 'old-md' },
				'typst/rules.typ': { path: 'typst/rules.typ', content: '#set page', sha: 'old-typ' },
			},
			dirtyPaths: ['docs/a.md', 'typst/rules.typ'],
			branch: 'docs-review',
		})).rejects.toThrow(/writeCommit/);
	});
});
