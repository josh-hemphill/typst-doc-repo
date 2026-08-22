import type { WorkspaceRemote } from './workspace-remote.ts';
import { describe, expect, it } from 'vitest';
import { createDefaultManifest } from '@/domain/workspace-model.ts';
import {
	isProbablyBinaryWorkspacePath,
	loadWorkspaceFromRemote,
	writeDirtyWorkspaceFiles,
} from './workspace-remote.ts';

interface FakeRef {
	rootPath: string;
	branch: string;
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
						content: JSON.stringify(createDefaultManifest('Remote handbook')),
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

	it('writes dirty files and returns updated SHAs', async() => {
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
			commitMessage: (path) => `Update ${path}`,
		});
		expect(writes).toEqual(['workspace/docs/a.md']);
		expect(result.count).toBe(1);
		expect(result.files['docs/a.md']?.sha).toBe('sha-workspace/docs/a.md');
	});
});
