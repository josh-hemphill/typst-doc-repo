import { describe, expect, it } from 'vitest';
import {
	gitlabTokenForOrigin,
	knownGitlabOrigins,
	LEGACY_GITLAB_TOKEN_MAP_KEY,
	parseGitlabTokenMap,
	serializeGitlabTokenMap,
	upsertGitlabToken,
} from './gitlab-credentials.ts';

describe('gitlab credentials map', () => {
	it('keeps separate tokens per GitLab instance', () => {
		let map = parseGitlabTokenMap(null);
		map = upsertGitlabToken(map, 'https://gitlab.com', 'glpat-com');
		map = upsertGitlabToken(map, 'gitlab.example.com', 'glpat-work');
		expect(gitlabTokenForOrigin(map, 'https://gitlab.com/')).toBe('glpat-com');
		expect(gitlabTokenForOrigin(map, 'https://gitlab.example.com')).toBe('glpat-work');
		expect(knownGitlabOrigins(map)).toEqual([
			'https://gitlab.com',
			'https://gitlab.example.com',
		]);
	});

	it('uses a legacy single token as fallback until an origin-specific token is saved', () => {
		const map = parseGitlabTokenMap(null, 'glpat-old');
		expect(gitlabTokenForOrigin(map, 'https://gitlab.example.com')).toBe('glpat-old');
		expect(gitlabTokenForOrigin(map, 'https://gitlab.com')).toBe('glpat-old');
		const next = upsertGitlabToken(map, 'https://gitlab.example.com', 'glpat-work');
		expect(gitlabTokenForOrigin(next, 'https://gitlab.example.com')).toBe('glpat-work');
		expect(gitlabTokenForOrigin(next, 'https://gitlab.com')).toBe('');
		expect(next[LEGACY_GITLAB_TOKEN_MAP_KEY]).toBeUndefined();
	});

	it('round-trips storage JSON and ignores malformed payloads', () => {
		const stored = serializeGitlabTokenMap({
			'https://gitlab.com': 'glpat-com',
		});
		expect(parseGitlabTokenMap(stored)['https://gitlab.com']).toBe('glpat-com');
		expect(parseGitlabTokenMap('{not-json', 'legacy')).toEqual({
			[LEGACY_GITLAB_TOKEN_MAP_KEY]: 'legacy',
		});
		expect(parseGitlabTokenMap(null, '  ')).toEqual({});
	});

	it('clears one origin without dropping the others', () => {
		let map = upsertGitlabToken({}, 'https://gitlab.com', 'a');
		map = upsertGitlabToken(map, 'https://gitlab.example.com', 'b');
		map = upsertGitlabToken(map, 'https://gitlab.com', '');
		expect(gitlabTokenForOrigin(map, 'https://gitlab.com')).toBe('');
		expect(gitlabTokenForOrigin(map, 'https://gitlab.example.com')).toBe('b');
	});
});
