import { describe, expect, it } from 'vitest';
import {
	corsFailureMessage,
	extractHttpStatus,
	kindForHttpStatus,
	messageForRemoteError,
	messageForRemoteKind,
	REMOTE_AUTH_MESSAGE,
	REMOTE_CONFLICT_MESSAGE,
	REMOTE_DENIED_MESSAGE,
	REMOTE_NOT_FOUND_MESSAGE,
	REMOTE_RATE_LIMIT_MESSAGE,
	REMOTE_TYPST_MESSAGE,
} from './remote-error.ts';

describe('remote error taxonomy', () => {
	it('maps each HTTP kind to publisher copy', () => {
		expect(messageForRemoteError(new Error('GitLab API 401: Bad credentials'), 'gitlab')).toBe(REMOTE_AUTH_MESSAGE);
		expect(messageForRemoteError(new Error('GitHub API 403: nope'), 'github')).toBe(REMOTE_DENIED_MESSAGE);
		expect(messageForRemoteError(new Error('GitLab API 404: Not Found'), 'gitlab')).toBe(REMOTE_NOT_FOUND_MESSAGE);
		expect(messageForRemoteError({ status: 409 }, 'github')).toBe(REMOTE_CONFLICT_MESSAGE);
		expect(messageForRemoteError(new Error('GitHub API 422: Update is not a fast forward'), 'github')).toBe(REMOTE_CONFLICT_MESSAGE);
		expect(messageForRemoteError(new Error('GitLab API 429: Rate limit'), 'gitlab')).toBe(REMOTE_RATE_LIMIT_MESSAGE);
		expect(messageForRemoteError(new TypeError('Failed to fetch'), 'gitlab')).toMatch(/must allow CORS/);
		expect(messageForRemoteError(new Error(corsFailureMessage('GitLab', 'Failed to fetch')), 'gitlab')).toContain('GitLab request failed');
		expect(messageForRemoteError(new Error('GitLab API 500: boom'), 'gitlab')).toBe('GitLab API 500: boom');
		expect(kindForHttpStatus(401)).toBe('auth');
		expect(kindForHttpStatus(403)).toBe('denied');
		expect(kindForHttpStatus(404)).toBe('not_found');
		expect(kindForHttpStatus(409)).toBe('conflict');
		expect(kindForHttpStatus(429)).toBe('rate_limit');
		expect(kindForHttpStatus(422, 'not a fast forward')).toBe('conflict');
		expect(extractHttpStatus({ statusCode: '404' })).toBe(404);
		expect(messageForRemoteKind('typst')).toBe(REMOTE_TYPST_MESSAGE);
	});
});
