import type { UnsavedLeaveChoice } from '@/domain/unsaved-workspace.ts';
import { useConfirmDialog } from '@/composables/use-confirm-dialog';
import {
	SAMPLE_LOCAL_ONLY_SAVE_HINT,
	UNSAVED_BROWSER_ONLY_MESSAGE,
	UNSAVED_CHANGES_TITLE,
} from '@/domain/unsaved-workspace.ts';
import { useWorkspaceStore } from '@/stores/workspace';

/**
 * Builds the unpublished-changes prompt for leave and Save review.
 */
export function useUnsavedWorkspace() {
	const workspace = useWorkspaceStore();
	const { promptUnsaved } = useConfirmDialog();

	async function promptLeave(): Promise<UnsavedLeaveChoice> {
		return promptUnsaved({
			title: UNSAVED_CHANGES_TITLE,
			message: UNSAVED_BROWSER_ONLY_MESSAGE,
			dirtyPaths: workspace.dirtyPaths,
			showDiscard: true,
			showSave: workspace.canPublishSave && !workspace.saveBlockedReason,
			extraNote: workspace.canSaveRemote
				? (workspace.remoteHostLabel ? `Saving publishes to ${workspace.remoteHostLabel}.` : undefined)
				: SAMPLE_LOCAL_ONLY_SAVE_HINT,
		});
	}

	async function promptSaveReview(): Promise<UnsavedLeaveChoice> {
		return promptUnsaved({
			title: UNSAVED_CHANGES_TITLE,
			message: UNSAVED_BROWSER_ONLY_MESSAGE,
			dirtyPaths: workspace.dirtyPaths,
			showDiscard: false,
			showSave: true,
			extraNote: workspace.remoteHostLabel
				? `Saving publishes to ${workspace.remoteHostLabel}.`
				: undefined,
		});
	}

	return {
		promptLeave,
		promptSaveReview,
	};
}
