/**
 * Publisher-facing remote / Typst error kinds for toasts and loadError.
 */
export type RemoteErrorKind
	= | 'auth'
		| 'denied'
		| 'not_found'
		| 'conflict'
		| 'cors'
		| 'rate_limit'
		| 'connector'
		| 'typst'
		| 'unknown';

export const REMOTE_AUTH_MESSAGE = 'Sign in or paste a token for this host.';
export const REMOTE_DENIED_MESSAGE = 'GitLab/GitHub denied this account for that project.';
export const REMOTE_NOT_FOUND_MESSAGE = 'Project or file not found, or you do not have access.';
export const REMOTE_CONFLICT_MESSAGE = 'The branch changed. Reload and retry Save.';
export const REMOTE_RATE_LIMIT_MESSAGE = 'The host rate-limited this browser. Wait and retry.';
export const REMOTE_TYPST_MESSAGE = 'Preview/PDF is blocked in this host (CSP/WASM).';
export const REMOTE_CORS_HINT
	= 'Hosted instances must allow CORS from this app origin, or put the API behind a same-origin proxy.';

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
 * Reads 401/403/404/409/429 from forge fetch, connector SDK, or `GitLab API nnn:` text.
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
 * Builds the CORS / same-origin proxy sentence used by GitLab and GitHub fetch adapters.
 */
export function corsFailureMessage(host: string, detail: string): string {
	return `${host} request failed (${detail}). ${REMOTE_CORS_HINT}`;
}

/**
 * Classifies an HTTP status (and optional payload text) into a remote error kind.
 */
export function kindForHttpStatus(status: number, detail = ''): RemoteErrorKind | undefined {
	if (status === 401) {
		return 'auth';
	}
	if (status === 403) {
		return 'denied';
	}
	if (status === 404) {
		return 'not_found';
	}
	if (status === 409) {
		return 'conflict';
	}
	if (status === 429) {
		return 'rate_limit';
	}
	if (status === 422 && /fast.?forward/i.test(detail)) {
		return 'conflict';
	}
	return undefined;
}

/**
 * Returns the publisher-facing sentence for a classified remote error kind.
 */
export function messageForRemoteKind(kind: RemoteErrorKind, raw = ''): string {
	switch (kind) {
		case 'auth':
			return REMOTE_AUTH_MESSAGE;
		case 'denied':
			return REMOTE_DENIED_MESSAGE;
		case 'not_found':
			return REMOTE_NOT_FOUND_MESSAGE;
		case 'conflict':
			return REMOTE_CONFLICT_MESSAGE;
		case 'cors':
			return /must allow CORS/i.test(raw) ? raw : `The request failed. ${REMOTE_CORS_HINT}`;
		case 'rate_limit':
			return REMOTE_RATE_LIMIT_MESSAGE;
		case 'typst':
			return REMOTE_TYPST_MESSAGE;
		case 'connector':
		case 'unknown':
			return raw;
	}
}

function isCorsFailure(error: unknown, raw: string): boolean {
	if (error instanceof TypeError) {
		return true;
	}
	return /failed to fetch/i.test(raw) || /must allow CORS/i.test(raw);
}

/**
 * Turns an unknown forge/network failure into a publisher-facing sentence.
 */
export function messageForRemoteError(
	error: unknown,
	_context: 'gitlab' | 'github' | 'typst' | 'generic' = 'generic',
): string {
	const raw = error instanceof Error ? error.message : String(error);
	if (isCorsFailure(error, raw)) {
		return messageForRemoteKind('cors', raw);
	}
	const status = extractHttpStatus(error);
	if (status !== undefined) {
		const kind = kindForHttpStatus(status, raw);
		if (kind) {
			return messageForRemoteKind(kind, raw);
		}
	}
	return raw;
}
