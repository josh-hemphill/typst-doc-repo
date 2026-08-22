import { describe, expect, it } from 'vitest';
import { REMOTE_NOT_FOUND_MESSAGE } from './remote-error.ts';
import {
	connectorMissingMessage,
	extractHttpStatus,
	GITHUB_HOSTED_MESSAGE,
	messageForStudioError,
	StudioError,
	typstFailureMessage,
} from './studio-error.ts';

describe('studio errors', () => {
	it('maps GitLab HTTP failures through the remote taxonomy', () => {
		expect(extractHttpStatus('GitLab API 403: Forbidden')).toBe(403);
		expect(extractHttpStatus(new Error('GitLab API 404: Not Found'))).toBe(404);
		expect(extractHttpStatus({ status: 401 })).toBe(401);
		expect(extractHttpStatus('file 403.txt is missing')).toBeUndefined();
		expect(messageForStudioError(new Error('GitLab API 404: Not Found'), 'gitlab')).toBe(REMOTE_NOT_FOUND_MESSAGE);
		expect(messageForStudioError(new StudioError('connector-missing', connectorMissingMessage('gitlab.example.com')))).toContain('gitlab.example.com');
		expect(messageForStudioError(new Error('boom'), 'typst')).toBe(typstFailureMessage('boom'));
		expect(messageForStudioError(new StudioError('github-hosted', GITHUB_HOSTED_MESSAGE), 'github')).toBe(GITHUB_HOSTED_MESSAGE);
		expect(extractHttpStatus({ statusCode: '404' })).toBe(404);
		expect(extractHttpStatus(403)).toBe(403);
		expect(messageForStudioError(new Error('GitHub API 403: nope'), 'github')).toBe('GitLab/GitHub denied this account for that project.');
		expect(connectorMissingMessage('')).toContain('this GitLab instance');
	});
});
