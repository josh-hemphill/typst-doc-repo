import { describe, expect, it, vi } from 'vitest';
import {
	FetchJsonError,
	fetchJsonWithRetry,
	retryAfterDelayMs,
} from './http.ts';

function jsonResponse(body: unknown, status: number, headers?: HeadersInit): Response {
	return new Response(JSON.stringify(body), { status, headers });
}

describe('fetchJsonWithRetry', () => {
	it('retries 429 then succeeds without waiting real time', async() => {
		const sleep = vi.fn(async(_ms: number) => {});
		const fetchImpl = vi.fn()
			.mockResolvedValueOnce(jsonResponse({ message: 'slow down' }, 429, { 'Retry-After': '2' }))
			.mockResolvedValueOnce(jsonResponse({ ok: true }, 200));
		const result = await fetchJsonWithRetry<{ ok: boolean }>({
			url: 'https://example.test/api',
			fetchImpl,
			sleep,
		});
		expect(result.body).toEqual({ ok: true });
		expect(fetchImpl).toHaveBeenCalledTimes(2);
		expect(sleep).toHaveBeenCalledTimes(1);
		expect(sleep).toHaveBeenCalledWith(2000);
	});

	it('does not retry 403', async() => {
		const sleep = vi.fn(async(_ms: number) => {});
		const fetchImpl = vi.fn(async() => jsonResponse({ message: 'nope' }, 403));
		await expect(fetchJsonWithRetry({
			url: 'https://example.test/api',
			fetchImpl,
			sleep,
		})).rejects.toMatchObject({
			name: 'FetchJsonError',
			status: 403,
			detail: 'nope',
		});
		expect(fetchImpl).toHaveBeenCalledTimes(1);
		expect(sleep).not.toHaveBeenCalled();
	});

	it('retries 503 up to three times then throws', async() => {
		const sleep = vi.fn(async(_ms: number) => {});
		const fetchImpl = vi.fn(async() => jsonResponse({ message: 'unavailable' }, 503));
		await expect(fetchJsonWithRetry({
			url: 'https://example.test/api',
			fetchImpl,
			sleep,
		})).rejects.toBeInstanceOf(FetchJsonError);
		expect(fetchImpl).toHaveBeenCalledTimes(4);
		expect(sleep).toHaveBeenCalledTimes(3);
		expect(sleep.mock.calls.map((call) => call[0])).toEqual([500, 1000, 1500]);
	});
});

describe('retryAfterDelayMs', () => {
	it('falls back to 500ms times the attempt when Retry-After is missing', () => {
		expect(retryAfterDelayMs(new Response(null, { status: 429 }), 2)).toBe(1000);
	});
});
