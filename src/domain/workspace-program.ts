import type { WorkspaceManifest } from '@/domain/workspace-model.ts';
import {
	canonicalizeWorkspacePath,
	requireSafeGlobPattern,
	requireSafeWorkspacePath,
} from '@/domain/workspace-glob.ts';
import {
	createDefaultManifest,
	DEFAULT_MARKDOWN_DIR,
	DEFAULT_TYPST_DIR,
	joinWorkspacePath,
	RULES_BLOCKS_FILE,
	RULES_TYPST_FILE,

} from '@/domain/workspace-model.ts';

export const DEFAULT_CONTENT_SET_ID = 'default';
export const DEFAULT_RULE_SET_ID = 'default';
export const DEFAULT_DOCUMENT_ID = 'default';
export const DEFAULT_DOCUMENT_OUTPUT = 'document.pdf';

export interface ContentSetDefinition {
	files?: string[];
	include?: string[];
	exclude?: string[];
}

export interface RuleSetDefinition {
	blocks: string;
	generated: string;
}

export interface DocumentDefinition {
	id: string;
	label: string;
	metadata?: string;
	content: string[];
	rules: string;
	output: string;
}

export interface WorkspaceProgram {
	version: 1 | 2;
	title: string;
	description?: string;
	contentRoots: string[];
	contentSets: Record<string, ContentSetDefinition>;
	ruleSets: Record<string, RuleSetDefinition>;
	documents: DocumentDefinition[];
	markdownDir: string;
	typstDir: string;
	entryMarkdown: string;
	rulesBlocks: string;
	rulesTypst: string;
}

/**
 * Parses workspace.json as a v1 or v2 program without rewriting the source file.
 */
export function parseWorkspaceProgram(raw: string): WorkspaceProgram {
	const record = parseManifestRecord(raw);
	const version = readManifestVersion(record);
	if (version === 2) {
		return parseVersion2Program(record);
	}
	return programFromLegacyManifest(parseLegacyManifestRecord(record));
}

/**
 * Parses workspace.json and projects it onto the v1 manifest fields.
 */
export function parseWorkspaceManifest(raw: string): WorkspaceManifest {
	return toLegacyWorkspaceManifest(parseWorkspaceProgram(raw));
}

/**
 * Builds the default sample program using the v1 layout.
 */
export function createDefaultWorkspaceProgram(title = 'Documentation'): WorkspaceProgram {
	return programFromLegacyManifest(createDefaultManifest(title));
}

/**
 * Projects a program onto the v1 manifest fields used by existing loaders.
 */
export function toLegacyWorkspaceManifest(program: WorkspaceProgram): WorkspaceManifest {
	return {
		title: program.title,
		description: program.description,
		markdownDir: program.markdownDir,
		typstDir: program.typstDir,
		entryMarkdown: program.entryMarkdown,
		rulesBlocks: program.rulesBlocks,
		rulesTypst: program.rulesTypst,
	};
}

/**
 * True when the program was authored as manifest v2 rather than a v1 projection.
 */
export function isVersion2Program(program: WorkspaceProgram): boolean {
	return program.version === 2;
}

function parseManifestRecord(raw: string): Record<string, unknown> {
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
	return parsed as Record<string, unknown>;
}

function readManifestVersion(record: Record<string, unknown>): 1 | 2 {
	if (record.version === undefined || record.version === null) {
		return 1;
	}
	if (record.version === 1 || record.version === 2) {
		return record.version;
	}
	throw new Error('workspace.json version must be 1 or 2.');
}

function parseLegacyManifestRecord(record: Record<string, unknown>): WorkspaceManifest {
	const title = readRequiredString(record, 'title');
	return {
		title,
		description: readOptionalString(record, 'description'),
		markdownDir: readOptionalPath(record, 'markdownDir') ?? DEFAULT_MARKDOWN_DIR,
		typstDir: readOptionalPath(record, 'typstDir') ?? DEFAULT_TYPST_DIR,
		entryMarkdown: readOptionalPath(record, 'entryMarkdown') ?? joinWorkspacePath(DEFAULT_MARKDOWN_DIR, 'index.md'),
		rulesBlocks: readOptionalPath(record, 'rulesBlocks') ?? joinWorkspacePath(DEFAULT_TYPST_DIR, RULES_BLOCKS_FILE),
		rulesTypst: readOptionalPath(record, 'rulesTypst') ?? joinWorkspacePath(DEFAULT_TYPST_DIR, RULES_TYPST_FILE),
	};
}

function programFromLegacyManifest(manifest: WorkspaceManifest): WorkspaceProgram {
	const output = `${slugify(manifest.title) || 'document'}.pdf`;
	return {
		version: 1,
		title: manifest.title,
		description: manifest.description,
		contentRoots: [manifest.markdownDir],
		contentSets: {
			[DEFAULT_CONTENT_SET_ID]: {
				files: [manifest.entryMarkdown],
			},
		},
		ruleSets: {
			[DEFAULT_RULE_SET_ID]: {
				blocks: manifest.rulesBlocks,
				generated: manifest.rulesTypst,
			},
		},
		documents: [{
			id: DEFAULT_DOCUMENT_ID,
			label: manifest.title,
			metadata: manifest.entryMarkdown,
			content: [DEFAULT_CONTENT_SET_ID],
			rules: DEFAULT_RULE_SET_ID,
			output,
		}],
		markdownDir: manifest.markdownDir,
		typstDir: manifest.typstDir,
		entryMarkdown: manifest.entryMarkdown,
		rulesBlocks: manifest.rulesBlocks,
		rulesTypst: manifest.rulesTypst,
	};
}

function parseVersion2Program(record: Record<string, unknown>): WorkspaceProgram {
	const title = readRequiredString(record, 'title');
	const contentRoots = readStringArray(record, 'contentRoots').map((path) => requireSafeWorkspacePath(path, 'contentRoots entry'));
	const contentSets = readContentSets(record.contentSets);
	const ruleSets = readRuleSets(record.ruleSets);
	const documents = readDocuments(record.documents);
	validateReferences(contentSets, ruleSets, documents);
	const firstDocument = documents[0];
	if (!firstDocument) {
		throw new Error('workspace.json documents must contain at least one document.');
	}
	const firstRuleSet = ruleSets[firstDocument.rules];
	const firstContentSet = contentSets[firstDocument.content[0] ?? ''];
	const markdownDir = contentRoots[0]
		?? dirnameOf(firstDocument.metadata)
		?? DEFAULT_MARKDOWN_DIR;
	const typstDir = dirnameOf(firstRuleSet?.generated) ?? dirnameOf(firstRuleSet?.blocks) ?? DEFAULT_TYPST_DIR;
	const entryMarkdown = firstDocument.metadata
		?? firstContentSet?.files?.[0]
		?? joinWorkspacePath(markdownDir, 'index.md');
	return {
		version: 2,
		title,
		description: readOptionalString(record, 'description'),
		contentRoots: contentRoots.length > 0 ? contentRoots : [markdownDir],
		contentSets,
		ruleSets,
		documents,
		markdownDir,
		typstDir,
		entryMarkdown,
		rulesBlocks: firstRuleSet?.blocks ?? joinWorkspacePath(typstDir, RULES_BLOCKS_FILE),
		rulesTypst: firstRuleSet?.generated ?? joinWorkspacePath(typstDir, RULES_TYPST_FILE),
	};
}

function readContentSets(value: unknown): Record<string, ContentSetDefinition> {
	const record = readObjectMap(value, 'contentSets');
	const result: Record<string, ContentSetDefinition> = {};
	for (const [id, raw] of Object.entries(record)) {
		assertSafeId(id, 'content set');
		if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
			throw new Error(`workspace.json contentSets.${id} must be an object.`);
		}
		const entry = raw as Record<string, unknown>;
		result[id] = {
			files: readOptionalPathArray(entry, 'files'),
			include: readOptionalGlobArray(entry, 'include'),
			exclude: readOptionalGlobArray(entry, 'exclude'),
		};
	}
	return result;
}

function readRuleSets(value: unknown): Record<string, RuleSetDefinition> {
	const record = readObjectMap(value, 'ruleSets');
	const result: Record<string, RuleSetDefinition> = {};
	for (const [id, raw] of Object.entries(record)) {
		assertSafeId(id, 'rule set');
		if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
			throw new Error(`workspace.json ruleSets.${id} must be an object.`);
		}
		const entry = raw as Record<string, unknown>;
		result[id] = {
			blocks: requireSafeWorkspacePath(readRequiredString(entry, 'blocks'), `ruleSets.${id}.blocks`),
			generated: requireSafeWorkspacePath(readRequiredString(entry, 'generated'), `ruleSets.${id}.generated`),
		};
	}
	if (Object.keys(result).length === 0) {
		throw new Error('workspace.json ruleSets must contain at least one rule set.');
	}
	return result;
}

function readDocuments(value: unknown): DocumentDefinition[] {
	if (!Array.isArray(value)) {
		throw new TypeError('workspace.json documents must be an array.');
	}
	const documents: DocumentDefinition[] = [];
	const seen = new Set<string>();
	for (const [index, raw] of value.entries()) {
		if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
			throw new Error(`workspace.json documents[${index}] must be an object.`);
		}
		const entry = raw as Record<string, unknown>;
		const id = readRequiredString(entry, 'id');
		assertSafeId(id, 'document');
		if (seen.has(id)) {
			throw new Error(`workspace.json documents contain duplicate id "${id}".`);
		}
		seen.add(id);
		const label = readOptionalString(entry, 'label') ?? id;
		const metadata = readOptionalPath(entry, 'metadata');
		const content = readStringArray(entry, 'content');
		if (content.length === 0) {
			throw new Error(`workspace.json documents[${index}].content must list at least one content set.`);
		}
		documents.push({
			id,
			label,
			metadata,
			content,
			rules: readRequiredString(entry, 'rules'),
			output: readOptionalPath(entry, 'output') ?? DEFAULT_DOCUMENT_OUTPUT,
		});
	}
	return documents;
}

function validateReferences(
	contentSets: Record<string, ContentSetDefinition>,
	ruleSets: Record<string, RuleSetDefinition>,
	documents: DocumentDefinition[],
): void {
	for (const document of documents) {
		if (!ruleSets[document.rules]) {
			throw new Error(`Document "${document.id}" references unknown rule set "${document.rules}".`);
		}
		for (const contentId of document.content) {
			if (!contentSets[contentId]) {
				throw new Error(`Document "${document.id}" references unknown content set "${contentId}".`);
			}
		}
	}
}

function readObjectMap(value: unknown, field: string): Record<string, unknown> {
	if (value === undefined || value === null) {
		throw new Error(`workspace.json is missing required object "${field}".`);
	}
	if (typeof value !== 'object' || Array.isArray(value)) {
		throw new TypeError(`workspace.json field "${field}" must be an object.`);
	}
	return value as Record<string, unknown>;
}

function readStringArray(record: Record<string, unknown>, field: string): string[] {
	const value = record[field];
	if (value === undefined || value === null) {
		throw new Error(`workspace.json is missing required array "${field}".`);
	}
	return readPathLikeArray(value, field);
}

function readOptionalStringArray(record: Record<string, unknown>, field: string): string[] | undefined {
	const value = record[field];
	if (value === undefined || value === null) {
		return undefined;
	}
	return readPathLikeArray(value, field);
}

function readOptionalPathArray(record: Record<string, unknown>, field: string): string[] | undefined {
	const values = readOptionalStringArray(record, field);
	return values?.map((path) => requireSafeWorkspacePath(path, field));
}

function readOptionalGlobArray(record: Record<string, unknown>, field: string): string[] | undefined {
	const values = readOptionalStringArray(record, field);
	return values?.map((pattern) => requireSafeGlobPattern(pattern, field));
}

function readPathLikeArray(value: unknown, field: string): string[] {
	if (!Array.isArray(value)) {
		throw new TypeError(`workspace.json field "${field}" must be an array.`);
	}
	return value.map((entry, index) => {
		if (typeof entry !== 'string' || entry.trim().length === 0) {
			throw new TypeError(`workspace.json field "${field}[${index}]" must be a string.`);
		}
		return entry.trim();
	});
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

function readOptionalPath(record: Record<string, unknown>, key: string): string | undefined {
	const value = readOptionalString(record, key);
	return value ? requireSafeWorkspacePath(value, key) : undefined;
}

function assertSafeId(id: string, kind: string): void {
	if (!/^[a-z][\w-]*$/i.test(id)) {
		throw new Error(`workspace.json ${kind} id "${id}" must start with a letter and use only letters, digits, "_" or "-".`);
	}
}

function dirnameOf(path: string | undefined): string | undefined {
	if (!path) {
		return undefined;
	}
	const canonical = canonicalizeWorkspacePath(path);
	if (!canonical) {
		return undefined;
	}
	const index = canonical.lastIndexOf('/');
	if (index <= 0) {
		return undefined;
	}
	return canonical.slice(0, index);
}

function slugify(value: string): string {
	return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
