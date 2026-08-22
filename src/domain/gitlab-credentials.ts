import { normalizeGitlabOrigin } from '@/domain/workspace-model.ts';

export const GITLAB_TOKENS_STORAGE_KEY = 'typst-doc-studio.gitlab-tokens';
export const LEGACY_GITLAB_TOKEN_STORAGE_KEY = 'typst-doc-studio.gitlab-token';

/** Internal map key for a pre-multi-instance single token that has no origin yet. */
export const LEGACY_GITLAB_TOKEN_MAP_KEY = '__legacy__';

/**
 * Parses a per-origin GitLab token map, migrating a legacy single token as a fallback.
 */
export function parseGitlabTokenMap(raw: string | null, legacyToken?: string | null): Record<string, string> {
	const map: Record<string, string> = {};
	if (raw) {
		try {
			const parsed = JSON.parse(raw) as unknown;
			if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
				for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
					if (typeof value !== 'string' || value.trim().length === 0) {
						continue;
					}
					if (key === LEGACY_GITLAB_TOKEN_MAP_KEY) {
						map[LEGACY_GITLAB_TOKEN_MAP_KEY] = value.trim();
						continue;
					}
					map[normalizeGitlabOrigin(key)] = value.trim();
				}
			}
		}
		catch {
			// Ignore malformed storage and fall through to the legacy key.
		}
	}
	const fallback = legacyToken?.trim() ?? '';
	if (fallback.length > 0 && !Object.keys(map).some((key) => key !== LEGACY_GITLAB_TOKEN_MAP_KEY)) {
		map[LEGACY_GITLAB_TOKEN_MAP_KEY] = fallback;
	}
	return map;
}

/**
 * Serializes origin-keyed GitLab tokens for sessionStorage.
 */
export function serializeGitlabTokenMap(map: Record<string, string>): string {
	return JSON.stringify(map);
}

/**
 * Returns the token stored for one GitLab instance.
 */
export function gitlabTokenForOrigin(map: Record<string, string>, origin: string): string {
	const key = normalizeGitlabOrigin(origin);
	return map[key] ?? map[LEGACY_GITLAB_TOKEN_MAP_KEY] ?? '';
}

/**
 * Stores or clears the token for one GitLab instance. A specific origin drops the legacy fallback.
 */
export function upsertGitlabToken(
	map: Record<string, string>,
	origin: string,
	token: string,
): Record<string, string> {
	const key = normalizeGitlabOrigin(origin);
	const next = { ...map };
	const trimmed = token.trim();
	if (trimmed.length === 0) {
		delete next[key];
		return next;
	}
	next[key] = trimmed;
	delete next[LEGACY_GITLAB_TOKEN_MAP_KEY];
	return next;
}

/**
 * Lists GitLab origins that have a saved token (excludes the legacy fallback).
 */
export function knownGitlabOrigins(map: Record<string, string>): string[] {
	return Object.keys(map)
		.filter((key) => key !== LEGACY_GITLAB_TOKEN_MAP_KEY)
		.sort((left, right) => left.localeCompare(right));
}
