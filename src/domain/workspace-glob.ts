import { normalizeWorkspacePath } from '@/domain/workspace-model.ts';

const GLOB_ESCAPE_RE = /[|\\{}()[\]^$+.]/g;

/**
 * Collapses `.` segments and rejects `..` or absolute paths.
 */
export function canonicalizeWorkspacePath(path: string): string | null {
	const posix = path.replaceAll('\\', '/');
	if (posix.startsWith('/') || /^[a-z]:/i.test(posix)) {
		return null;
	}
	const normalized = normalizeWorkspacePath(posix);
	if (normalized.length === 0) {
		return '';
	}
	const parts: string[] = [];
	for (const part of normalized.split('/')) {
		if (part.length === 0 || part === '.') {
			continue;
		}
		if (part === '..') {
			return null;
		}
		parts.push(part);
	}
	return parts.join('/');
}

/**
 * Returns a canonical workspace path or throws when the path escapes the root.
 */
export function requireSafeWorkspacePath(path: string, label = 'Path'): string {
	const canonical = canonicalizeWorkspacePath(path);
	if (canonical === null || canonical.length === 0) {
		throw new Error(`${label} "${path}" is not a safe workspace-relative path.`);
	}
	return canonical;
}

/**
 * True when a workspace-relative path matches a `*` / `**` glob.
 */
export function matchWorkspaceGlob(path: string, pattern: string): boolean {
	const canonicalPath = canonicalizeWorkspacePath(path);
	const canonicalPattern = canonicalizeGlobPattern(pattern);
	if (canonicalPath === null || canonicalPattern === null) {
		return false;
	}
	return globToRegExp(canonicalPattern).test(canonicalPath);
}

/**
 * Returns a canonical workspace glob or throws when the pattern escapes the root.
 */
export function requireSafeGlobPattern(pattern: string, label = 'Glob'): string {
	const canonical = canonicalizeGlobPattern(pattern);
	if (canonical === null || canonical.length === 0) {
		throw new Error(`${label} "${pattern}" is not a safe workspace-relative glob.`);
	}
	return canonical;
}

/**
 * Filters and sorts paths that match any include glob and no exclude glob.
 */
export function filterWorkspaceGlobs(
	paths: readonly string[],
	include: readonly string[],
	exclude: readonly string[] = [],
): string[] {
	const includePatterns = include.map((pattern) => requireSafeGlobPattern(pattern, 'include'));
	const excludePatterns = exclude.map((pattern) => requireSafeGlobPattern(pattern, 'exclude'));
	const matched: string[] = [];
	for (const path of paths) {
		const canonical = canonicalizeWorkspacePath(path);
		if (canonical === null || canonical.length === 0) {
			continue;
		}
		const included = includePatterns.length === 0
			? false
			: includePatterns.some((pattern) => globToRegExp(pattern).test(canonical));
		if (!included) {
			continue;
		}
		if (excludePatterns.some((pattern) => globToRegExp(pattern).test(canonical))) {
			continue;
		}
		matched.push(canonical);
	}
	return matched.sort((left, right) => left.localeCompare(right));
}

/**
 * Collapses `.` segments and rejects `..` or absolute globs.
 */
export function canonicalizeGlobPattern(pattern: string): string | null {
	const posix = pattern.replaceAll('\\', '/');
	if (posix.startsWith('/') || /^[a-z]:/i.test(posix)) {
		return null;
	}
	const normalized = normalizeWorkspacePath(posix);
	const parts: string[] = [];
	for (const part of normalized.split('/')) {
		if (part.length === 0 || part === '.') {
			continue;
		}
		if (part === '..') {
			return null;
		}
		parts.push(part);
	}
	return parts.join('/');
}

function globToRegExp(pattern: string): RegExp {
	let index = 0;
	let source = '^';
	while (index < pattern.length) {
		if (pattern.startsWith('**/', index)) {
			source += '(?:.*/)?';
			index += 3;
			continue;
		}
		if (pattern.startsWith('**', index) && (index + 2 === pattern.length || pattern[index + 2] === '/')) {
			source += '.*';
			index += 2;
			continue;
		}
		const current = pattern[index];
		if (current === '*') {
			source += '[^/]*';
			index += 1;
			continue;
		}
		if (current === '?') {
			source += '[^/]';
			index += 1;
			continue;
		}
		source += current.replace(GLOB_ESCAPE_RE, '\\$&');
		index += 1;
	}
	source += '$';
	return new RegExp(source);
}
