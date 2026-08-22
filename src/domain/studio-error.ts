import { messageForRemoteError } from '@/domain/remote-error.ts';

export { extractHttpStatus } from '@/domain/remote-error.ts';

/**
 * User-facing GitLab / Typst / connector errors for standalone and hosted modes.
 */
export type StudioErrorKind
	= | 'gitlab-denied'
		| 'connector-missing'
		| 'github-hosted'
		| 'typst'
		| 'generic';

export { REMOTE_DENIED_MESSAGE as GITLAB_DENIED_MESSAGE } from '@/domain/remote-error.ts';

export const GITHUB_HOSTED_MESSAGE
	= 'GitHub remotes are not available in the Code App. Open a GitLab project, or use the standalone studio for GitHub.';

export class StudioError extends Error {
	readonly kind: StudioErrorKind;
	readonly status?: number;

	constructor(kind: StudioErrorKind, message: string, status?: number) {
		super(message);
		this.name = 'StudioError';
		this.kind = kind;
		this.status = status;
	}
}

/**
 * Builds the hosted “no connection for this GitLab host” message.
 */
export function connectorMissingMessage(originHost: string): string {
	const host = originHost.trim() || 'this GitLab instance';
	return `GitLab connection is not connected for ${host}. Create a Power Platform connection for that instance (one PAT per host). Tokens stay in the connection, not in this app.`;
}

/**
 * Builds a Typst / CSP compile failure message.
 */
export function typstFailureMessage(detail: string): string {
	return `Typst could not compile (${detail}). If this is a published Code App, check worker-src and WASM CSP.`;
}

/**
 * Turns an unknown failure into a publisher-facing sentence.
 */
export function messageForStudioError(
	error: unknown,
	context: 'gitlab' | 'github' | 'typst' | 'generic' = 'generic',
): string {
	if (error instanceof StudioError) {
		return error.message;
	}
	if (context === 'typst') {
		const raw = error instanceof Error ? error.message : String(error);
		return typstFailureMessage(raw);
	}
	return messageForRemoteError(error, context);
}
