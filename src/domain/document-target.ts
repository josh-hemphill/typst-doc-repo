import type { WorkspaceFile } from '@/domain/workspace-model.ts';
import type { ContentSetDefinition, DocumentDefinition, RuleSetDefinition, WorkspaceProgram } from '@/domain/workspace-program.ts';
import {
	canonicalizeWorkspacePath,
	filterWorkspaceGlobs,
	matchWorkspaceGlob,
	requireSafeWorkspacePath,
} from '@/domain/workspace-glob.ts';
import {

	DEFAULT_DOCUMENT_ID,

} from '@/domain/workspace-program.ts';

export type DocumentTargetDiagnosticLevel = 'error' | 'warning';

export interface DocumentTargetDiagnostic {
	level: DocumentTargetDiagnosticLevel;
	code: string;
	message: string;
	path?: string;
	targetId?: string;
	contentSetId?: string;
}

export interface ResolvedContentSet {
	id: string;
	sourcePaths: string[];
	missingPaths: string[];
}

export interface ResolvedDocumentTarget {
	id: string;
	label: string;
	metadataPath: string | null;
	sourcePaths: string[];
	missingPaths: string[];
	ruleSet: RuleSetDefinition;
	rulesId: string;
	output: string;
	diagnostics: DocumentTargetDiagnostic[];
}

/**
 * Resolves one document target against the files currently known in the workspace.
 */
export function resolveDocumentTarget(
	program: WorkspaceProgram,
	availablePaths: readonly string[],
	targetId = DEFAULT_DOCUMENT_ID,
): ResolvedDocumentTarget {
	const document = program.documents.find((entry) => entry.id === targetId);
	if (!document) {
		return {
			id: targetId,
			label: targetId,
			metadataPath: null,
			sourcePaths: [],
			missingPaths: [],
			ruleSet: fallbackRuleSet(program),
			rulesId: program.documents[0]?.rules ?? Object.keys(program.ruleSets)[0] ?? '',
			output: 'document.pdf',
			diagnostics: [{
				level: 'error',
				code: 'unknown-document',
				message: `Unknown document target "${targetId}".`,
				targetId,
			}],
		};
	}
	return resolveKnownDocument(program, document, availablePaths);
}

/**
 * Resolves every document target in program order.
 */
export function resolveDocumentTargets(
	program: WorkspaceProgram,
	availablePaths: readonly string[],
): ResolvedDocumentTarget[] {
	return program.documents.map((document) => resolveKnownDocument(program, document, availablePaths));
}

/**
 * Expands one content set into ordered Markdown paths.
 */
export function resolveContentSet(
	id: string,
	definition: ContentSetDefinition,
	availablePaths: readonly string[],
): ResolvedContentSet {
	const available = uniqueCanonicalPaths(availablePaths);
	const availableSet = new Set(available);
	const exclude = definition.exclude ?? [];
	const explicit: string[] = [];
	const missingPaths: string[] = [];
	for (const raw of definition.files ?? []) {
		const path = requireSafeWorkspacePath(raw, 'files');
		if (isExcluded(path, exclude)) {
			continue;
		}
		if (!availableSet.has(path)) {
			missingPaths.push(path);
			continue;
		}
		explicit.push(path);
	}
	const included = filterWorkspaceGlobs(available, definition.include ?? [], exclude);
	const sourcePaths: string[] = [];
	const seen = new Set<string>();
	for (const path of [...explicit, ...included]) {
		if (seen.has(path)) {
			continue;
		}
		seen.add(path);
		sourcePaths.push(path);
	}
	return { id, sourcePaths, missingPaths };
}

function resolveKnownDocument(
	program: WorkspaceProgram,
	document: DocumentDefinition,
	availablePaths: readonly string[],
): ResolvedDocumentTarget {
	const diagnostics: DocumentTargetDiagnostic[] = [];
	const ruleSet = program.ruleSets[document.rules];
	if (!ruleSet) {
		diagnostics.push({
			level: 'error',
			code: 'unknown-rule-set',
			message: `Document "${document.id}" references unknown rule set "${document.rules}".`,
			targetId: document.id,
		});
	}
	const sourcePaths: string[] = [];
	const missingPaths: string[] = [];
	const seen = new Set<string>();
	for (const contentId of document.content) {
		const definition = program.contentSets[contentId];
		if (!definition) {
			diagnostics.push({
				level: 'error',
				code: 'unknown-content-set',
				message: `Document "${document.id}" references unknown content set "${contentId}".`,
				targetId: document.id,
				contentSetId: contentId,
			});
			continue;
		}
		const resolved = resolveContentSet(contentId, definition, availablePaths);
		for (const path of resolved.missingPaths) {
			missingPaths.push(path);
			diagnostics.push({
				level: 'error',
				code: 'missing-source',
				message: `Content set "${contentId}" lists missing file "${path}".`,
				path,
				targetId: document.id,
				contentSetId: contentId,
			});
		}
		for (const path of resolved.sourcePaths) {
			if (seen.has(path)) {
				continue;
			}
			seen.add(path);
			sourcePaths.push(path);
		}
	}
	const metadataPath = document.metadata ?? null;
	if (metadataPath && !uniqueCanonicalPaths(availablePaths).includes(metadataPath)) {
		diagnostics.push({
			level: 'error',
			code: 'missing-metadata',
			message: `Document "${document.id}" metadata file "${metadataPath}" is missing.`,
			path: metadataPath,
			targetId: document.id,
		});
	}
	if (sourcePaths.length === 0) {
		diagnostics.push({
			level: 'error',
			code: 'empty-document',
			message: `Document "${document.id}" resolved to no Markdown sources.`,
			targetId: document.id,
		});
	}
	return {
		id: document.id,
		label: document.label,
		metadataPath,
		sourcePaths,
		missingPaths: unique(missingPaths),
		ruleSet: ruleSet ?? fallbackRuleSet(program),
		rulesId: document.rules,
		output: document.output,
		diagnostics,
	};
}

/**
 * Collects every path a program may need for preview or publish of one target.
 */
export function requiredPathsForTarget(target: ResolvedDocumentTarget): string[] {
	const paths = [...target.sourcePaths, target.ruleSet.blocks, target.ruleSet.generated];
	if (target.metadataPath) {
		paths.unshift(target.metadataPath);
	}
	return unique(paths);
}

export function fileExistsInWorkspace(files: readonly WorkspaceFile[], path: string): boolean {
	const canonical = canonicalizeWorkspacePath(path);
	if (canonical === null) {
		return false;
	}
	return files.some((file) => canonicalizeWorkspacePath(file.path) === canonical);
}

function fallbackRuleSet(program: WorkspaceProgram): RuleSetDefinition {
	const first = Object.values(program.ruleSets)[0];
	return first ?? {
		blocks: 'typst/rules.blocks.json',
		generated: 'typst/rules.typ',
	};
}

function isExcluded(path: string, exclude: readonly string[]): boolean {
	return exclude.some((pattern) => matchWorkspaceGlob(path, pattern));
}

function uniqueCanonicalPaths(paths: readonly string[]): string[] {
	const result: string[] = [];
	const seen = new Set<string>();
	for (const path of paths) {
		const canonical = canonicalizeWorkspacePath(path);
		if (canonical === null || canonical.length === 0 || seen.has(canonical)) {
			continue;
		}
		seen.add(canonical);
		result.push(canonical);
	}
	return result;
}

function unique(paths: readonly string[]): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const path of paths) {
		if (seen.has(path)) {
			continue;
		}
		seen.add(path);
		result.push(path);
	}
	return result;
}
