import type { LoadedWorkspace, WorkspaceFile } from '@/domain/workspace-model.ts';
import { WORKSPACE_MANIFEST_FILE } from '@/domain/workspace-model.ts';
import { parseWorkspaceManifest } from '@/domain/workspace-program.ts';

const SAMPLE_GLOB = import.meta.glob([
	'../../workspace/**',
	'!../../workspace/typst/packages/**',
], {
	query: '?raw',
	import: 'default',
	eager: true,
});

/**
 * Loads the Markdown + Typst sample workspace bundled with this app.
 */
export function loadSampleWorkspace(): LoadedWorkspace {
	const files: WorkspaceFile[] = Object.entries(SAMPLE_GLOB).map(([key, content]) => ({
		path: toWorkspacePath(key),
		content,
	})).filter((file) => file.path.length > 0);
	const manifestFile = files.find((file) => file.path === WORKSPACE_MANIFEST_FILE);
	if (!manifestFile) {
		throw new Error('Bundled sample is missing workspace.json.');
	}
	return {
		source: { kind: 'sample' },
		manifest: parseWorkspaceManifest(manifestFile.content),
		files,
	};
}

function toWorkspacePath(globKey: string): string {
	const normalized = globKey.replaceAll('\\', '/');
	const marker = '/workspace/';
	const index = normalized.lastIndexOf(marker);
	if (index >= 0) {
		return normalized.slice(index + marker.length);
	}
	return normalized.replace(/^\.\.\/\.\.\/workspace\//, '');
}
