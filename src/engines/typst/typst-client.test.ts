import type { TypstSnippet } from './typst-runtime.ts';
import { describe, expect, it } from 'vitest';
import { createTypstEngine } from './typst-client.ts';

function stubSnippet(): TypstSnippet {
	return {
		setCompilerInitOptions() {},
		setRendererInitOptions() {},
		async svg() {
			return '<svg data-typst="main"></svg>';
		},
		async pdf() {
			return new Uint8Array([1, 2, 3]);
		},
	};
}

class FakeWorker {
	onmessage: ((event: MessageEvent) => void) | null = null;
	private readonly messageListeners: Array<(event: MessageEvent) => void> = [];
	private readonly errorListeners: Array<(event: ErrorEvent) => void> = [];

	addEventListener(type: string, listener: EventListener): void {
		if (type === 'message') {
			this.messageListeners.push(listener as (event: MessageEvent) => void);
			return;
		}
		if (type === 'error') {
			this.errorListeners.push(listener);
		}
	}

	removeEventListener(type: string, listener: EventListener): void {
		if (type === 'message') {
			const index = this.messageListeners.indexOf(listener as (event: MessageEvent) => void);
			if (index >= 0) {
				this.messageListeners.splice(index, 1);
			}
		}
	}

	postMessage(data: { id: number; type: string; format?: string }): void {
		queueMicrotask(() => {
			if (data.type === 'init') {
				this.emit({ id: data.id, type: 'ready' });
				return;
			}
			if (data.format === 'pdf') {
				this.emit({ id: data.id, type: 'pdf', pdf: new ArrayBuffer(2) });
				return;
			}
			this.emit({ id: data.id, type: 'svg', svg: '<svg data-typst="worker"></svg>' });
		});
	}

	terminate(): void {}

	private emit(data: unknown): void {
		const event = { data } as MessageEvent;
		for (const listener of this.messageListeners) {
			listener(event);
		}
	}
}

describe('createTypstEngine', () => {
	it('uses the worker when construction succeeds', async() => {
		const engine = createTypstEngine({
			createWorker: () => new FakeWorker() as unknown as Worker,
			loadSnippet: async() => {
				throw new Error('main thread should not load');
			},
		});
		await engine.ensureEngine();
		expect(engine.compileMode.value).toBe('worker');
		const result = await engine.compile('#set page(width: 1cm)\nHello', 'svg');
		expect(result).toMatchObject({ type: 'svg', svg: '<svg data-typst="worker"></svg>' });
	});

	it('falls back to the main thread when Worker construction fails', async() => {
		const engine = createTypstEngine({
			createWorker: () => {
				throw new Error('Refused to create a worker');
			},
			loadSnippet: async() => stubSnippet(),
		});
		await engine.ensureEngine();
		expect(engine.compileMode.value).toBe('main');
		expect(engine.status.value).toBe('ready');
		const result = await engine.compile('#set page(width: 1cm)\nHello', 'svg');
		expect(result).toMatchObject({ type: 'svg', svg: '<svg data-typst="main"></svg>' });
	});

	it('falls back when Worker is unavailable', async() => {
		const engine = createTypstEngine({
			workerAvailable: false,
			loadSnippet: async() => stubSnippet(),
		});
		await engine.ensureEngine();
		expect(engine.compileMode.value).toBe('main');
		const pdf = await engine.compile('Hello', 'pdf');
		expect(pdf.type).toBe('pdf');
	});
});
