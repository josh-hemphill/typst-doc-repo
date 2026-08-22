import type { TypstWorkerRequest, TypstWorkerResponse } from './typst-protocol.ts';
import type { TypstSnippet } from './typst-runtime.ts';
import { compileTypstSnippet, loadTypstSnippet } from './typst-runtime.ts';

const ctx = globalThis as unknown as DedicatedWorkerGlobalScope;

let snippet: TypstSnippet | null = null;

ctx.addEventListener('message', (event: MessageEvent<TypstWorkerRequest>) => {
	void handle(event.data);
});

async function handle(request: TypstWorkerRequest): Promise<void> {
	try {
		if (request.type === 'init') {
			snippet = await loadTypstSnippet();
			post({ id: request.id, type: 'ready' });
			return;
		}
		if (!snippet) {
			snippet = await loadTypstSnippet();
		}
		const response = await compileTypstSnippet(snippet, request);
		if (response.type === 'pdf') {
			ctx.postMessage(response, [response.pdf]);
			return;
		}
		post(response);
	}
	catch(error) {
		post({
			id: request.id,
			type: 'error',
			message: error instanceof Error ? error.message : String(error),
		});
	}
}

function post(message: TypstWorkerResponse): void {
	ctx.postMessage(message);
}
