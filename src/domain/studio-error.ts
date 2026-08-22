/**
 * User-facing GitLab / Typst / connector errors for standalone and hosted modes.
 */
export type StudioErrorKind
	= | 'gitlab-denied'
		| 'connector-missing'
		| 'github-hosted'
		| 'typst'
		| 'generic';

export const GITLAB_DENIED_MESSAGE
	= 'GitLab denied this account for that project. You need membership on that GitLab instance; the app cannot bypass ACLs.';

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

function numericHttpStatus(value: unknown): number | undefined {
	if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) {
		return value;
	}
	if (typeof value === 'string' && /^\d{3}$/.test(value)) {
		const parsed = Number(value);
		if (parsed >= 100 && parsed <= 599) {
			return parsed;
		}
	}
	return undefined;
}

function statusFromText(raw: string): number | undefined {
	const api = raw.match(/(?:GitLab|GitHub) API (\d{3})/i);
	if (api) {
		return Number(api[1]);
	}
	const statusWord = raw.match(/\b(?:status|code)[:\s]+(\d{3})\b/i);
	if (statusWord) {
		return Number(statusWord[1]);
	}
	return undefined;
}

/**
 * Reads 401/403/404 from GitLab fetch, connector SDK, or `GitLab API nnn:` text.
 */
export function extractHttpStatus(error: unknown): number | undefined {
	if (typeof error === 'string') {
		return statusFromText(error);
	}
	const fromNumber = numericHttpStatus(error);
	if (fromNumber) {
		return fromNumber;
	}
	if (error && typeof error === 'object') {
		const record = error as Record<string, unknown>;
		const fromField = numericHttpStatus(record.status) ?? numericHttpStatus(record.statusCode);
		if (fromField) {
			return fromField;
		}
		if (error instanceof Error) {
			return statusFromText(error.message);
		}
	}
	return undefined;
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
	const raw = error instanceof Error ? error.message : String(error);
	if (context === 'typst') {
		return typstFailureMessage(raw);
	}
	const status = extractHttpStatus(error);
	if (context === 'gitlab' && (status === 401 || status === 403 || status === 404)) {
		return GITLAB_DENIED_MESSAGE;
	}
	if (context === 'github' && /GitHub/i.test(raw) && (status === 401 || status === 403 || status === 404)) {
		return 'GitHub denied this account for that repository.';
	}
	return raw;
}
