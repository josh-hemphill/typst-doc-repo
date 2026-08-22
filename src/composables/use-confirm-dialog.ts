/**
 * Promise-based confirm dialog hosted once under the app shell.
 */
import type { UnsavedLeaveChoice } from '@/domain/unsaved-workspace.ts';
import { ref, shallowRef } from 'vue';

export type ConfirmDialogKind = 'confirm' | 'unsaved';
export type ConfirmDialogChoice = 'cancel' | 'confirm' | UnsavedLeaveChoice;

export interface ConfirmDialogOptions {
	title: string;
	message: string;
	confirmText?: string;
	cancelText?: string;
	color?: string;
	kind?: ConfirmDialogKind;
	dirtyPaths?: readonly string[];
	extraNote?: string;
	showSave?: boolean;
	showDiscard?: boolean;
	saveText?: string;
	discardText?: string;
}

interface QueuedConfirm {
	options: ConfirmDialogOptions;
	resolve: (choice: ConfirmDialogChoice) => void;
}

const open = ref(false);
const options = shallowRef<ConfirmDialogOptions | null>(null);
let resolver: ((choice: ConfirmDialogChoice) => void) | null = null;
const queue: QueuedConfirm[] = [];

function showNext(): void {
	const next = queue.shift();
	if (!next) {
		options.value = null;
		open.value = false;
		resolver = null;
		return;
	}
	options.value = next.options;
	open.value = true;
	resolver = next.resolve;
}

async function enqueue(next: ConfirmDialogOptions): Promise<ConfirmDialogChoice> {
	return new Promise((resolve) => {
		if (resolver || open.value) {
			queue.push({ options: next, resolve });
			return;
		}
		options.value = next;
		open.value = true;
		resolver = resolve;
	});
}

/**
 * Clears in-flight confirm state between tests.
 */
export function resetConfirmDialogForTests(): void {
	queue.length = 0;
	options.value = null;
	open.value = false;
	resolver = null;
}

/**
 * App-wide confirm API (module singleton; mount dialog in AppShell).
 */
export function useConfirmDialog() {
	async function confirm(next: ConfirmDialogOptions): Promise<boolean> {
		const choice = await enqueue({
			...next,
			kind: next.kind ?? 'confirm',
		});
		return choice === 'confirm';
	}

	async function promptUnsaved(next: ConfirmDialogOptions): Promise<UnsavedLeaveChoice> {
		const choice = await enqueue({
			...next,
			kind: 'unsaved',
			showDiscard: next.showDiscard ?? true,
			showSave: next.showSave ?? false,
		});
		if (choice === 'save' || choice === 'discard') {
			return choice;
		}
		return 'cancel';
	}

	function resolve(choice: ConfirmDialogChoice | boolean): void {
		const mapped: ConfirmDialogChoice = typeof choice === 'boolean'
			? (choice ? 'confirm' : 'cancel')
			: choice;
		const current = resolver;
		resolver = null;
		open.value = false;
		current?.(mapped);
		showNext();
	}

	return {
		open,
		options,
		confirm,
		promptUnsaved,
		resolve,
	};
}
