import type { LoadedWorkspace, WorkspaceFile, WorkspaceSource } from '@/domain/workspace-model.ts';
import {
	joinWorkspacePath,
	parseWorkspaceManifest,
	toWorkspaceRelative,
	WORKSPACE_MANIFEST_FILE,
} from '@/domain/workspace-model.ts';

export interface WorkspaceRemoteFile {
	path: string;
	sha: string;
}

export interface WorkspaceRemoteFileContent {
	path: string;
	sha: string;
	content: string;
}

export interface WorkspaceRemoteWriteInput {
	path: string;
	content: string;
	message: string;
	sha?: string;
	branch: string;
}

export interface WorkspaceRemote<TRef> {
	listWorkspaceFiles: (ref: TRef) => Promise<WorkspaceRemoteFile[]>;
	readFile: (ref: TRef, path: string) => Promise<WorkspaceRemoteFileContent>;
	writeFile: (ref: TRef, input: WorkspaceRemoteWriteInput) => Promise<{ path: string; sha: string }>;
}

const WORKSPACE_BINARY_PATH_RE = /\.(?:png|jpe?g|gif|webp|pdf|woff2?|ttf|otf|zip)$/i;

/**
 * Returns true when a repo path looks like a binary the studio should skip.
 */
export function isProbablyBinaryWorkspacePath(path: string): boolean {
	return WORKSPACE_BINARY_PATH_RE.test(path);
}

/**
 * Loads workspace.json and text files through any forge remote.
 */
export async function loadWorkspaceFromRemote<TRef>(input: {
	remote: WorkspaceRemote<TRef>;
	ref: TRef;
	rootPath: string;
	toSource: (ref: TRef) => WorkspaceSource;
}): Promise<LoadedWorkspace> {
	const entries = await input.remote.listWorkspaceFiles(input.ref);
	const files: WorkspaceFile[] = [];
	for (const entry of entries) {
		if (isProbablyBinaryWorkspacePath(entry.path)) {
			continue;
		}
		const blob = await input.remote.readFile(input.ref, entry.path);
		const relative = toWorkspaceRelative(blob.path, input.rootPath);
		if (!relative) {
			continue;
		}
		files.push({
			path: relative,
			content: blob.content,
			sha: blob.sha,
		});
	}
	const manifestFile = files.find((file) => file.path === WORKSPACE_MANIFEST_FILE);
	if (!manifestFile) {
		throw new Error(`Workspace is missing ${WORKSPACE_MANIFEST_FILE} under "${input.rootPath || '/'}".`);
	}
	return {
		source: input.toSource(input.ref),
		manifest: parseWorkspaceManifest(manifestFile.content),
		files,
	};
}

/**
 * Writes dirty workspace-relative files through any forge remote.
 */
export async function writeDirtyWorkspaceFiles<TRef>(input: {
	remote: Pick<WorkspaceRemote<TRef>, 'writeFile'>;
	ref: TRef;
	rootPath: string;
	files: Record<string, WorkspaceFile>;
	dirtyPaths: readonly string[];
	branch: string;
	commitMessage: (path: string) => string;
}): Promise<{ count: number; files: Record<string, WorkspaceFile> }> {
	let nextFiles = input.files;
	const changed = [...input.dirtyPaths];
	for (const path of changed) {
		const file = nextFiles[path];
		if (!file) {
			continue;
		}
		const result = await input.remote.writeFile(input.ref, {
			path: joinWorkspacePath(input.rootPath, path),
			content: file.content,
			message: input.commitMessage(path),
			sha: file.sha,
			branch: input.branch,
		});
		nextFiles = {
			...nextFiles,
			[path]: { ...file, sha: result.sha },
		};
	}
	return {
		count: changed.length,
		files: nextFiles,
	};
}
