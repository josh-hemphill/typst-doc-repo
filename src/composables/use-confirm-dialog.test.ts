import { afterEach, describe, expect, it } from 'vitest';
import {
	resetConfirmDialogForTests,
	useConfirmDialog,
} from './use-confirm-dialog.ts';

describe('useConfirmDialog', () => {
	afterEach(() => {
		resetConfirmDialogForTests();
	});

	it('resolves a two-way confirm and drains a queued prompt', async() => {
		const dialog = useConfirmDialog();
		const first = dialog.confirm({ title: 'Reset?', message: 'Lose edits?' });
		const second = dialog.confirm({ title: 'Again?', message: 'Queued' });
		expect(dialog.open.value).toBe(true);
		expect(dialog.options.value?.title).toBe('Reset?');
		dialog.resolve(true);
		await expect(first).resolves.toBe(true);
		expect(dialog.options.value?.title).toBe('Again?');
		dialog.resolve(false);
		await expect(second).resolves.toBe(false);
		expect(dialog.open.value).toBe(false);
	});

	it('resolves unsaved leave three ways', async() => {
		const dialog = useConfirmDialog();
		const cancel = dialog.promptUnsaved({
			title: 'Unpublished local changes',
			message: 'These edits exist only in this browser until Save.',
			showSave: true,
		});
		dialog.resolve('cancel');
		await expect(cancel).resolves.toBe('cancel');

		const discard = dialog.promptUnsaved({
			title: 'Unpublished local changes',
			message: 'body',
			showSave: true,
		});
		dialog.resolve('discard');
		await expect(discard).resolves.toBe('discard');

		const save = dialog.promptUnsaved({
			title: 'Unpublished local changes',
			message: 'body',
			showSave: true,
		});
		dialog.resolve('save');
		await expect(save).resolves.toBe('save');
	});
});
