import type { TypstCompileFormat, TypstEngineStatus, TypstWorkerRequest, TypstWorkerResponse } from './typst-protocol.ts';
import type { TypstSnippet } from './typst-runtime.ts';
import { ref, shallowRef } from 'vue';
import { compileTypstSnippet, loadTypstSnippet } from './typst-runtime.ts';

export type TypstCompileMode = 'worker' | 'main' | null;

export interface TypstEngineDependencies {
	/** Set false to force the main-thread path (tests / CSP probes). */
	workerAvailable?: boolean;
	createWorker?: () => Worker;
	loadSnippet?: () => Promise<TypstSnippet>;
}

/**
 * Creates a Typst engine that prefers a module worker and falls back to the main thread.
 */
export function createTypstEngine(deps: TypstEngineDependencies = {}) {
	const status = ref<TypstEngineStatus>('idle');
	const lastError = ref<string | null>(null);
	const compileMode = ref<TypstCompileMode>(null);
	const worker = shallowRef<Worker | null>(null);
	let snippet: TypstSnippet | null = null;
	let nextId = 1;
	const pending = new Map<number, {
		resolve: (value: TypstWorkerResponse) => void;
		reject: (error: Error) => void;
	}>();
	let startPromise: Promise<void> | null = null;

	async function ensureEngine(): Promise<void> {
		if (status.value === 'ready') {
			return;
		}
		if (startPromise) {
			await startPromise;
			return;
		}
		startPromise = start();
		try {
			await startPromise;
		}
		finally {
			startPromise = null;
		}
	}

	async function start(): Promise<void> {
		status.value = 'loading';
		lastError.value = null;
		try {
			await startWorker();
			compileMode.value = 'worker';
			status.value = 'ready';
			return;
		}
		catch(error) {
			teardownWorker();
			lastError.value = error instanceof Error ? error.message : String(error);
		}
		try {
			snippet = await (deps.loadSnippet ?? loadTypstSnippet)();
			compileMode.value = 'main';
			status.value = 'ready';
			lastError.value = null;
		}
		catch(error) {
			status.value = 'error';
			lastError.value = error instanceof Error ? error.message : String(error);
			throw error instanceof Error ? error : new Error(String(error));
		}
	}

	async function startWorker(): Promise<void> {
		if (deps.workerAvailable === false && !deps.createWorker) {
			throw new Error('Web workers are not available.');
		}
		if (!deps.createWorker && typeof Worker === 'undefined') {
			throw new Error('Web workers are not available.');
		}
		const instance = deps.createWorker
			? deps.createWorker()
			: new Worker(new URL('./typst.worker.ts', import.meta.url), { type: 'module' });
		worker.value = instance;
		instance.addEventListener('message', onMessage);
		instance.addEventListener('error', onWorkerError);
		await send({ id: nextId++, type: 'init' });
	}

	function teardownWorker(): void {
		const instance = worker.value;
		if (!instance) {
			return;
		}
		instance.removeEventListener('message', onMessage);
		instance.removeEventListener('error', onWorkerError);
		instance.terminate();
		worker.value = null;
		for (const waiter of pending.values()) {
			waiter.reject(new Error('Typst worker was stopped.'));
		}
		pending.clear();
	}

	async function compile(mainContent: string, format: TypstCompileFormat): Promise<TypstWorkerResponse> {
		await ensureEngine();
		if (status.value === 'error' || status.value === 'unavailable') {
			throw new Error(lastError.value ?? 'Typst engine is not available.');
		}
		const request = {
			id: nextId++,
			type: 'compile' as const,
			mainContent,
			format,
		};
		if (compileMode.value === 'main') {
			if (!snippet) {
				throw new Error('Typst snippet is not initialized.');
			}
			return compileTypstSnippet(snippet, request);
		}
		return send(request);
	}

	async function send(request: TypstWorkerRequest): Promise<TypstWorkerResponse> {
		const instance = worker.value;
		if (!instance) {
			return Promise.reject(new Error('Typst worker is not running.'));
		}
		return new Promise((resolve, reject) => {
			pending.set(request.id, { resolve, reject });
			instance.postMessage(request);
		});
	}

	function onMessage(event: MessageEvent<TypstWorkerResponse>): void {
		const response = event.data;
		const waiter = pending.get(response.id);
		if (!waiter) {
			return;
		}
		pending.delete(response.id);
		if (response.type === 'error') {
			waiter.reject(new Error(response.message));
			return;
		}
		waiter.resolve(response);
	}

	function onWorkerError(event: ErrorEvent): void {
		const message = event.message || 'Typst worker failed.';
		for (const waiter of pending.values()) {
			waiter.reject(new Error(message));
		}
		pending.clear();
	}

	return {
		status,
		lastError,
		compileMode,
		ensureEngine,
		compile,
	};
}

const defaultEngine = createTypstEngine();

/**
 * Starts the Typst engine during idle time so first paint is never blocked.
 */
export function startTypstEngineInBackground(): void {
	if (defaultEngine.status.value !== 'idle') {
		return;
	}
	const start = () => {
		void defaultEngine.ensureEngine().catch(() => {
			// Status and lastError are already set for the shell chip.
		});
	};
	if (typeof requestIdleCallback === 'function') {
		requestIdleCallback(() => start(), { timeout: 1500 });
		return;
	}
	window.setTimeout(start, 0);
}

/**
 * Shared Typst engine used by the preview pane and PDF export.
 */
export function useTypstEngine() {
	return defaultEngine;
}
