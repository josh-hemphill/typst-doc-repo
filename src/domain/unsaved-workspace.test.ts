import { describe, expect, it, vi } from 'vitest';
import {
	applyBeforeUnloadGuard,
	confirmUnsavedLeave,
	isLeavingWorkspace,
	listedDirtyPaths,
	MAX_UNSAVED_PATHS_SHOWN,
} from './unsaved-workspace.ts';

describe('unsaved workspace helpers', () => {
	it('caps dirty paths and counts the remainder', () => {
		expect(listedDirtyPaths(['a.md']).shown).toEqual(['a.md']);
		const paths = Array.from({ length: MAX_UNSAVED_PATHS_SHOWN + 3 }, (_, index) => `${index}.md`);
		const listed = listedDirtyPaths(paths);
		expect(listed.shown).toHaveLength(MAX_UNSAVED_PATHS_SHOWN);
		expect(listed.hiddenCount).toBe(3);
	});

	it('detects leaving one workspace for another', () => {
		const sample = { kind: 'sample' as const };
		const github = {
			kind: 'github' as const,
			github: { owner: 'acme', repo: 'docs', ref: 'main', rootPath: 'workspace' },
		};
		expect(isLeavingWorkspace(sample, sample)).toBe(false);
		expect(isLeavingWorkspace(sample, github)).toBe(true);
		expect(isLeavingWorkspace(github, {
			kind: 'github',
			github: { ...github.github, ref: 'docs-review' },
		})).toBe(true);
		expect(isLeavingWorkspace(github, github)).toBe(false);
	});

	it('opens without a prompt when clean or staying put', async() => {
		const prompt = vi.fn(async() => 'cancel' as const);
		const save = vi.fn(async() => {});
		await expect(confirmUnsavedLeave({
			isDirty: false,
			sameWorkspace: false,
			prompt,
			save,
		})).resolves.toBe(true);
		await expect(confirmUnsavedLeave({
			isDirty: true,
			sameWorkspace: true,
			prompt,
			save,
		})).resolves.toBe(true);
		expect(prompt).not.toHaveBeenCalled();
		expect(save).not.toHaveBeenCalled();
	});

	it('resolves cancel, discard, and save from the prompt', async() => {
		const save = vi.fn(async() => {});
		await expect(confirmUnsavedLeave({
			isDirty: true,
			sameWorkspace: false,
			prompt: async() => 'cancel',
			save,
		})).resolves.toBe(false);
		expect(save).not.toHaveBeenCalled();

		await expect(confirmUnsavedLeave({
			isDirty: true,
			sameWorkspace: false,
			prompt: async() => 'discard',
			save,
		})).resolves.toBe(true);
		expect(save).not.toHaveBeenCalled();

		await expect(confirmUnsavedLeave({
			isDirty: true,
			sameWorkspace: false,
			prompt: async() => 'save',
			save,
		})).resolves.toBe(true);
		expect(save).toHaveBeenCalledTimes(1);
	});

	it('does not proceed when Save throws', async() => {
		await expect(confirmUnsavedLeave({
			isDirty: true,
			sameWorkspace: false,
			prompt: async() => 'save',
			save: async() => {
				throw new Error('GitLab API 409: conflict');
			},
		})).rejects.toThrow(/409/);
	});

	it('arms beforeunload only when dirty', () => {
		const clean = { preventDefault: vi.fn(), returnValue: 'preset' };
		applyBeforeUnloadGuard(clean, false);
		expect(clean.preventDefault).not.toHaveBeenCalled();
		expect(clean.returnValue).toBe('preset');

		const dirty = { preventDefault: vi.fn(), returnValue: '' };
		applyBeforeUnloadGuard(dirty, true);
		expect(dirty.preventDefault).toHaveBeenCalledTimes(1);
		expect(dirty.returnValue).toBe('');
	});
});
