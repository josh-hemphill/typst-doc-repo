export const REMOTE_RETRY_STATUSES = new Set([429, 503]);
export const REMOTE_RETRY_MAX = 3;
export const REMOTE_RETRY_BASE_MS = 500;

export interface FetchJsonWithRetryInput {
	url: string;
	init?: RequestInit;
	fetchImpl?: typeof fetch;
	sleep?: (ms: number) => Promise<void>;
	maxRetries?: number;
}

export class FetchJsonError extends Error {
	readonly status: number;
	readonly detail: string;

	constructor(status: number, detail: string) {
		super(`${status}: ${detail}`);
		this.name = 'FetchJsonError';
		this.status = status;
		this.detail = detail;
	}
}

/**
 * Reads a forge error payload without throwing on empty or non-JSON bodies.
 */
export async function readHttpErrorDetail(response: Response): Promise<string> {
	try {
		const body = await response.json() as { message?: string | Record<string, unknown>; error?: string };
		if (typeof body.message === 'string') {
			return body.message;
		}
		if (body.message && typeof body.message === 'object') {
			return JSON.stringify(body.message);
		}
		return body.error ?? response.statusText;
	}
	catch {
		return response.statusText;
	}
}

/**
 * Delay before retry attempt `attempt` (1-based), honoring Retry-After when present.
 */
export function retryAfterDelayMs(response: Response, attempt: number): number {
	const raw = response.headers.get('Retry-After');
	if (raw) {
		const seconds = Number(raw);
		if (Number.isFinite(seconds) && seconds >= 0) {
			return seconds * 1000;
		}
		const date = Date.parse(raw);
		if (!Number.isNaN(date)) {
			return Math.max(0, date - Date.now());
		}
	}
	return REMOTE_RETRY_BASE_MS * attempt;
}

async function defaultSleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/**
 * Fetches JSON and retries 429/503 up to three times. Does not retry 401/403/404/409.
 */
export async function fetchJsonWithRetry<T>(input: FetchJsonWithRetryInput): Promise<{
	body: T;
	response: Response;
}> {
	const fetchImpl = input.fetchImpl ?? fetch;
	const sleep = input.sleep ?? defaultSleep;
	const maxRetries = input.maxRetries ?? REMOTE_RETRY_MAX;
	let attempt = 0;
	while (true) {
		const response = await fetchImpl(input.url, input.init);
		if (response.ok) {
			return {
				body: await response.json() as T,
				response,
			};
		}
		const retryable = REMOTE_RETRY_STATUSES.has(response.status);
		if (!retryable || attempt >= maxRetries) {
			throw new FetchJsonError(response.status, await readHttpErrorDetail(response));
		}
		attempt += 1;
		await sleep(retryAfterDelayMs(response, attempt));
	}
}
