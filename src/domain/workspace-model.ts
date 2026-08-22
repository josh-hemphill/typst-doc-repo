export const WORKSPACE_MANIFEST_FILE = 'workspace.json';
export const DEFAULT_MARKDOWN_DIR = 'docs';
export const DEFAULT_TYPST_DIR = 'typst';
export const RULES_BLOCKS_FILE = 'rules.blocks.json';
export const RULES_TYPST_FILE = 'rules.typ';
export const MARKDOWN_BODY_MARKER = '// MARKDOWN_BODY';

export interface WorkspaceManifest {
	title: string;
	description?: string;
	markdownDir: string;
	typstDir: string;
	entryMarkdown: string;
	rulesBlocks: string;
	rulesTypst: string;
}

export interface WorkspaceFile {
	path: string;
	content: string;
	/** Optimistic-concurrency token: GitHub blob SHA or GitLab last_commit_id. */
	sha?: string;
}

export type WorkspaceFileKind = 'markdown' | 'typst-rules' | 'typst-source' | 'other';

export interface GithubWorkspaceRef {
	owner: string;
	repo: string;
	ref: string;
	/** Directory inside the repo that contains workspace.json. */
	rootPath: string;
}

export interface GitlabWorkspaceRef {
	/** Origin of the GitLab instance, e.g. https://gitlab.example.com */
	origin: string;
	/** Full project path, including subgroups: group/sub/project */
	projectPath: string;
	ref: string;
	/** Directory inside the repo that contains workspace.json. */
	rootPath: string;
}

export const DEFAULT_GITLAB_ORIGIN = 'https://gitlab.com';
export const DEFAULT_WORKSPACE_REF = 'main';

/**
 * Normalizes a hosted GitLab origin to https://host with no /api/v4 suffix.
 */
export function normalizeGitlabOrigin(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		return DEFAULT_GITLAB_ORIGIN;
	}
	let value = trimmed.replace(/\/+$/, '');
	value = value.replace(/\/api\/v4$/i, '');
	if (!/^https?:\/\//i.test(value)) {
		value = `https://${value}`;
	}
	return value;
}

/**
 * Hostname of a GitLab origin, used to match Power Platform connections.
 */
export function gitlabOriginHost(origin: string): string {
	return new URL(normalizeGitlabOrigin(origin)).host.toLowerCase();
}

export type WorkspaceSource
	= | { kind: 'sample' }
		| { kind: 'github'; github: GithubWorkspaceRef }
		| { kind: 'gitlab'; gitlab: GitlabWorkspaceRef };

export interface LoadedWorkspace {
	source: WorkspaceSource;
	manifest: WorkspaceManifest;
	files: WorkspaceFile[];
}

/**
 * Normalizes a repo-relative path to POSIX form without a leading slash.
 */
export function normalizeWorkspacePath(path: string): string {
	return path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

/**
 * Joins workspace-relative path segments.
 */
export function joinWorkspacePath(...parts: string[]): string {
	return normalizeWorkspacePath(parts.filter(Boolean).join('/'));
}

/**
 * Strips the workspace root prefix from a repository path.
 */
export function toWorkspaceRelative(repoPath: string, rootPath: string): string {
	const normalized = normalizeWorkspacePath(repoPath);
	const prefix = normalizeWorkspacePath(rootPath);
	if (prefix.length === 0) {
		return normalized;
	}
	if (normalized === prefix) {
		return '';
	}
	if (normalized.startsWith(`${prefix}/`)) {
		return normalized.slice(prefix.length + 1);
	}
	return normalized;
}

/**
 * Returns the file kind used to pick the editor island.
 */
export function getWorkspaceFileKind(path: string): WorkspaceFileKind {
	const normalized = normalizeWorkspacePath(path).toLowerCase();
	if (normalized.endsWith('.md')) {
		return 'markdown';
	}
	if (normalized.endsWith(RULES_BLOCKS_FILE) || normalized.endsWith(RULES_TYPST_FILE)) {
		return 'typst-rules';
	}
	if (normalized.endsWith('.typ')) {
		return 'typst-source';
	}
	return 'other';
}

/**
 * Parses and validates a workspace.json document.
 */
export function parseWorkspaceManifest(raw: string): WorkspaceManifest {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw) as unknown;
	}
	catch {
		throw new Error('workspace.json is not valid JSON.');
	}
	if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('workspace.json must be an object.');
	}
	const record = parsed as Record<string, unknown>;
	const title = readRequiredString(record, 'title');
	return {
		title,
		description: readOptionalString(record, 'description'),
		markdownDir: readOptionalString(record, 'markdownDir') ?? DEFAULT_MARKDOWN_DIR,
		typstDir: readOptionalString(record, 'typstDir') ?? DEFAULT_TYPST_DIR,
		entryMarkdown: readOptionalString(record, 'entryMarkdown') ?? joinWorkspacePath(DEFAULT_MARKDOWN_DIR, 'index.md'),
		rulesBlocks: readOptionalString(record, 'rulesBlocks') ?? joinWorkspacePath(DEFAULT_TYPST_DIR, RULES_BLOCKS_FILE),
		rulesTypst: readOptionalString(record, 'rulesTypst') ?? joinWorkspacePath(DEFAULT_TYPST_DIR, RULES_TYPST_FILE),
	};
}

/**
 * Creates the default manifest used by the bundled sample workspace.
 */
export function createDefaultManifest(title = 'Documentation'): WorkspaceManifest {
	return {
		title,
		description: 'Markdown content with Typst publish rules.',
		markdownDir: DEFAULT_MARKDOWN_DIR,
		typstDir: DEFAULT_TYPST_DIR,
		entryMarkdown: joinWorkspacePath(DEFAULT_MARKDOWN_DIR, 'getting-started.md'),
		rulesBlocks: joinWorkspacePath(DEFAULT_TYPST_DIR, RULES_BLOCKS_FILE),
		rulesTypst: joinWorkspacePath(DEFAULT_TYPST_DIR, RULES_TYPST_FILE),
	};
}

function readRequiredString(record: Record<string, unknown>, key: string): string {
	const value = record[key];
	if (typeof value !== 'string' || value.trim().length === 0) {
		throw new Error(`workspace.json is missing required string "${key}".`);
	}
	return value.trim();
}

function readOptionalString(record: Record<string, unknown>, key: string): string | undefined {
	const value = record[key];
	if (value === undefined || value === null) {
		return undefined;
	}
	if (typeof value !== 'string') {
		throw new TypeError(`workspace.json field "${key}" must be a string.`);
	}
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : undefined;
}
