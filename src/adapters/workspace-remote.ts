import type { LoadedWorkspace, WorkspaceFile, WorkspaceSource } from '@/domain/workspace-model.ts';
import {
	joinWorkspacePath,
	normalizeWorkspacePath,
	toWorkspaceRelative,
	WORKSPACE_MANIFEST_FILE,
} from '@/domain/workspace-model.ts';
import { parseWorkspaceManifest } from '@/domain/workspace-program.ts';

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

export interface WorkspaceRemoteCommitFile {
	path: string;
	content: string;
	sha?: string;
}

export interface WorkspaceRemoteCommitInput {
	branch: string;
	message: string;
	files: WorkspaceRemoteCommitFile[];
}

export interface WorkspaceRemoteCommitResult {
	commitSha: string;
	files: Array<{ path: string; sha: string }>;
}

export interface WorkspaceRemote<TRef> {
	listWorkspaceFiles: (ref: TRef) => Promise<WorkspaceRemoteFile[]>;
	readFile: (ref: TRef, path: string) => Promise<WorkspaceRemoteFileContent>;
	writeFile: (ref: TRef, input: WorkspaceRemoteWriteInput) => Promise<{ path: string; sha: string }>;
	writeCommit?: (ref: TRef, input: WorkspaceRemoteCommitInput) => Promise<WorkspaceRemoteCommitResult>;
}

const WORKSPACE_BINARY_PATH_RE = /\.(?:png|jpe?g|gif|webp|pdf|woff2?|ttf|otf|zip)$/i;

export const MAX_WORKSPACE_FILES = 200;
export const MAX_WORKSPACE_FILE_BYTES = 512 * 1024;
export const MAX_WORKSPACE_BYTES = 8 * 1024 * 1024;
export const REMOTE_READ_CONCURRENCY = 6;

const utf8 = new TextEncoder();

/**
 * Returns true when a repo path looks like a binary the studio should skip.
 */
export function isProbablyBinaryWorkspacePath(path: string): boolean {
	return WORKSPACE_BINARY_PATH_RE.test(path);
}

/**
 * Builds the single Git commit message for a Save of one or more dirty files.
 */
export function workspaceSaveCommitMessage(paths: readonly string[]): string {
	if (paths.length === 1) {
		return `Update ${paths[0]} from Typst Doc Studio`;
	}
	return `Update ${paths.length} files from Typst Doc Studio`;
}

/**
 * Maps items with a bounded number of in-flight promises.
 */
export async function mapWithConcurrency<T, R>(
	items: readonly T[],
	concurrency: number,
	mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	if (items.length === 0) {
		return [];
	}
	const results: R[] = Array.from({ length: items.length });
	let nextIndex = 0;
	async function worker(): Promise<void> {
		while (true) {
			const index = nextIndex;
			nextIndex += 1;
			if (index >= items.length) {
				return;
			}
			results[index] = await mapper(items[index], index);
		}
	}
	const workerCount = Math.min(Math.max(1, concurrency), items.length);
	await Promise.all(Array.from({ length: workerCount }, async() => worker()));
	return results;
}

function byteLengthOf(content: string): number {
	return utf8.encode(content).byteLength;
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
	const textEntries = entries.filter((entry) => !isProbablyBinaryWorkspacePath(entry.path));
	if (textEntries.length > MAX_WORKSPACE_FILES) {
		throw new Error('workspace too large; raise the root or split the repo');
	}
	const blobs = await mapWithConcurrency(
		textEntries,
		REMOTE_READ_CONCURRENCY,
		async(entry) => input.remote.readFile(input.ref, entry.path),
	);
	const files: WorkspaceFile[] = [];
	let totalBytes = 0;
	for (const blob of blobs) {
		const relative = toWorkspaceRelative(blob.path, input.rootPath);
		if (!relative) {
			continue;
		}
		const bytes = byteLengthOf(blob.content);
		if (bytes > MAX_WORKSPACE_FILE_BYTES) {
			throw new Error(`File "${relative}" is larger than 512 KiB; raise the root or split the repo.`);
		}
		totalBytes += bytes;
		if (totalBytes > MAX_WORKSPACE_BYTES) {
			throw new Error('Workspace exceeds 8 MiB; raise the root or split the repo.');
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

function shaForWrittenPath(
	written: Array<{ path: string; sha: string }>,
	remotePath: string,
	relativePath: string,
): string | undefined {
	const remoteKey = normalizeWorkspacePath(remotePath);
	const relativeKey = normalizeWorkspacePath(relativePath);
	for (const file of written) {
		const key = normalizeWorkspacePath(file.path);
		if (key === remoteKey || key === relativeKey) {
			return file.sha;
		}
	}
	return undefined;
}

/**
 * Writes dirty workspace-relative files through any forge remote.
 */
export async function writeDirtyWorkspaceFiles<TRef>(input: {
	remote: Pick<WorkspaceRemote<TRef>, 'writeFile'> & Pick<Partial<WorkspaceRemote<TRef>>, 'writeCommit'>;
	ref: TRef;
	rootPath: string;
	files: Record<string, WorkspaceFile>;
	dirtyPaths: readonly string[];
	branch: string;
}): Promise<{
	count: number;
	files: Record<string, WorkspaceFile>;
	writtenPaths: string[];
	skippedPaths: string[];
}> {
	const skippedPaths = input.dirtyPaths.filter((path) => !input.files[path]);
	const changed = input.dirtyPaths.filter((path) => Boolean(input.files[path]));
	if (changed.length === 0) {
		return {
			count: 0,
			files: input.files,
			writtenPaths: [],
			skippedPaths,
		};
	}

	const payload = changed.map((path) => {
		const file = input.files[path];
		return {
			relativePath: path,
			remotePath: joinWorkspacePath(input.rootPath, path),
			content: file.content,
			sha: file.sha,
		};
	});

	if (typeof input.remote.writeCommit === 'function') {
		const result = await input.remote.writeCommit(input.ref, {
			branch: input.branch,
			message: workspaceSaveCommitMessage(changed),
			files: payload.map((file) => ({
				path: file.remotePath,
				content: file.content,
				sha: file.sha,
			})),
		});
		const nextFiles = { ...input.files };
		for (const file of payload) {
			const current = nextFiles[file.relativePath];
			if (!current) {
				continue;
			}
			const sha = shaForWrittenPath(result.files, file.remotePath, file.relativePath);
			if (sha) {
				nextFiles[file.relativePath] = { ...current, sha };
			}
		}
		return {
			count: changed.length,
			files: nextFiles,
			writtenPaths: [...changed],
			skippedPaths,
		};
	}

	if (changed.length > 1) {
		throw new Error('Atomic Save requires writeCommit when more than one file is dirty.');
	}

	const only = payload[0];
	const written = await input.remote.writeFile(input.ref, {
		path: only.remotePath,
		content: only.content,
		message: workspaceSaveCommitMessage(changed),
		sha: only.sha,
		branch: input.branch,
	});
	const current = input.files[only.relativePath];
	return {
		count: 1,
		files: {
			...input.files,
			[only.relativePath]: { ...current, sha: written.sha },
		},
		writtenPaths: [only.relativePath],
		skippedPaths,
	};
}
