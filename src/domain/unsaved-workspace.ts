import type { WorkspaceSource } from '@/domain/workspace-model.ts';
import { workspaceCacheKey } from '@/domain/workspace-cache.ts';

export const MAX_UNSAVED_PATHS_SHOWN = 8;

export const UNSAVED_CHANGES_TITLE = 'Unpublished local changes';
export const UNSAVED_BROWSER_ONLY_MESSAGE
	= 'These edits exist only in this browser until Save.';
export const SAMPLE_LOCAL_ONLY_SAVE_HINT
	= 'The bundled sample is local-only. Connect a GitHub or GitLab repo to publish.';
export const CLEAN_SAVE_HINT = 'No local changes to save.';
export const SAVING_HINT = 'Saving…';
export const STALE_REMOTE_SAVE_HINT
	= 'Retry the connection before Save, or save the local copy anyway.';
export const COPY_LINK_DISABLED_HINT
	= 'Connect a GitHub or GitLab repo to copy a share URL.';
export const EXPORT_PDF_WAIT_HINT = 'Wait until preview is ready.';
export const STALE_SAVE_ANYWAY_TITLE = 'Save local copy anyway?';
export const STALE_SAVE_ANYWAY_MESSAGE
	= 'The host was unreachable. Saving this browser copy can overwrite a newer commit on the branch.';
export const ROLE_COPY
	= 'Writers edit Markdown. Publishers edit Typst rules. Developers send this link.';

export type UnsavedLeaveChoice = 'cancel' | 'discard' | 'save';

/**
 * Caps dirty paths for the unpublished-changes dialog.
 */
export function listedDirtyPaths(paths: readonly string[]): {
	shown: string[];
	hiddenCount: number;
} {
	if (paths.length <= MAX_UNSAVED_PATHS_SHOWN) {
		return { shown: [...paths], hiddenCount: 0 };
	}
	return {
		shown: paths.slice(0, MAX_UNSAVED_PATHS_SHOWN),
		hiddenCount: paths.length - MAX_UNSAVED_PATHS_SHOWN,
	};
}

/**
 * True when switching would leave the current workspace for another.
 */
export function isLeavingWorkspace(current: WorkspaceSource, next: WorkspaceSource): boolean {
	return workspaceCacheKey(current) !== workspaceCacheKey(next);
}

/**
 * Prompts only when dirty and leaving; Save then proceed, or stay on failure.
 */
export async function confirmUnsavedLeave(input: {
	isDirty: boolean;
	sameWorkspace: boolean;
	prompt: () => Promise<UnsavedLeaveChoice>;
	save: () => Promise<void>;
}): Promise<boolean> {
	if (!input.isDirty || input.sameWorkspace) {
		return true;
	}
	const choice = await input.prompt();
	if (choice === 'cancel') {
		return false;
	}
	if (choice === 'save') {
		await input.save();
	}
	return true;
}

/**
 * Arms the native leave prompt when unpublished local changes exist.
 */
export function applyBeforeUnloadGuard(
	event: Pick<BeforeUnloadEvent, 'preventDefault'> & { returnValue: string },
	isDirty: boolean,
): void {
	if (!isDirty) {
		return;
	}
	event.preventDefault();
	event.returnValue = '';
}
