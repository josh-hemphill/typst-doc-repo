import { describe, expect, it } from 'vitest';
import {
	connectorMissingMessage,
	extractHttpStatus,
	GITLAB_DENIED_MESSAGE,
	GITHUB_HOSTED_MESSAGE,
	messageForStudioError,
	StudioError,
	typstFailureMessage,
} from './studio-error.ts';

describe('studio errors', () => {
	it('maps GitLab HTTP failures to an ACL sentence', () => {
		expect(extractHttpStatus('GitLab API 403: Forbidden')).toBe(403);
		expect(extractHttpStatus(new Error('GitLab API 404: Not Found'))).toBe(404);
		expect(extractHttpStatus({ status: 401 })).toBe(401);
		expect(extractHttpStatus('file 403.txt is missing')).toBeUndefined();
		expect(messageForStudioError(new Error('GitLab API 404: Not Found'), 'gitlab')).toBe(GITLAB_DENIED_MESSAGE);
		expect(messageForStudioError(new StudioError('connector-missing', connectorMissingMessage('gitlab.example.com')))).toContain('gitlab.example.com');
		expect(messageForStudioError(new Error('boom'), 'typst')).toBe(typstFailureMessage('boom'));
		expect(messageForStudioError(new StudioError('github-hosted', GITHUB_HOSTED_MESSAGE), 'github')).toBe(GITHUB_HOSTED_MESSAGE);
		expect(extractHttpStatus({ statusCode: '404' })).toBe(404);
		expect(extractHttpStatus(403)).toBe(403);
		expect(messageForStudioError(new Error('GitHub API 403: nope'), 'github')).toBe('GitHub denied this account for that repository.');
		expect(connectorMissingMessage('')).toContain('this GitLab instance');
	});
});
