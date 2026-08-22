import { describe, expect, it } from 'vitest';
import {
	canonicalizeGlobPattern,
	canonicalizeWorkspacePath,
	filterWorkspaceGlobs,
	matchWorkspaceGlob,
	requireSafeGlobPattern,
	requireSafeWorkspacePath,
} from './workspace-glob.ts';

describe('workspace glob', () => {
	it('canonicalizes relative paths and rejects escapes', () => {
		expect(canonicalizeWorkspacePath('docs/./a.md')).toBe('docs/a.md');
		expect(canonicalizeWorkspacePath('docs/../secret.md')).toBeNull();
		expect(canonicalizeWorkspacePath('/etc/passwd')).toBeNull();
		expect(canonicalizeWorkspacePath('C:\\docs\\a.md')).toBeNull();
		expect(() => requireSafeWorkspacePath('../x.md')).toThrow(/safe workspace-relative path/);
		expect(canonicalizeGlobPattern('docs/./**/*.md')).toBe('docs/**/*.md');
		expect(canonicalizeGlobPattern('../**/*.md')).toBeNull();
		expect(canonicalizeGlobPattern('/etc/**')).toBeNull();
		expect(() => requireSafeGlobPattern('../secret/**')).toThrow(/safe workspace-relative glob/);
	});

	it('matches * and ** globs', () => {
		expect(matchWorkspaceGlob('docs/a.md', '**/*.md')).toBe(true);
		expect(matchWorkspaceGlob('a.md', '**/*.md')).toBe(true);
		expect(matchWorkspaceGlob('docs/common/x/b.md', 'docs/common/**/*.md')).toBe(true);
		expect(matchWorkspaceGlob('docs/common/a.md', 'docs/common/**/*.md')).toBe(true);
		expect(matchWorkspaceGlob('docs/common.md', 'docs/common/**/*.md')).toBe(false);
		expect(matchWorkspaceGlob('docs/a.txt', '**/*.md')).toBe(false);
		expect(matchWorkspaceGlob('../a.md', '**/*.md')).toBe(false);
	});

	it('filters include globs then exclude globs and sorts the result', () => {
		expect(filterWorkspaceGlobs([
			'docs/z.md',
			'docs/common/a.md',
			'docs/common/drafts/skip.md',
			'docs/b.md',
		], ['docs/**/*.md'], ['docs/common/drafts/**'])).toEqual([
			'docs/b.md',
			'docs/common/a.md',
			'docs/z.md',
		]);
		expect(() => filterWorkspaceGlobs(['docs/a.md'], ['../**/*.md'])).toThrow(/safe workspace-relative glob/);
		expect(() => filterWorkspaceGlobs(['docs/a.md'], ['docs/**/*.md'], ['/etc/**'])).toThrow(/safe workspace-relative glob/);
	});
});
