import type { TypstCompileFormat, TypstWorkerResponse } from './typst-protocol.ts';

export interface TypstSnippet {
	setCompilerInitOptions: (options: { getModule: () => string }) => void;
	setRendererInitOptions: (options: { getModule: () => string }) => void;
	svg: (input: { mainContent: string }) => Promise<string>;
	pdf: (input: { mainContent: string }) => Promise<Uint8Array>;
}

/**
 * Loads the Typst compiler and renderer WASM (worker or main thread).
 */
export async function loadTypstSnippet(): Promise<TypstSnippet> {
	const [{ $typst }, compilerWasm, rendererWasm] = await Promise.all([
		import('@myriaddreamin/typst.ts'),
		import('@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url'),
		import('@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url'),
	]);
	$typst.setCompilerInitOptions({
		getModule: () => compilerWasm.default,
	});
	$typst.setRendererInitOptions({
		getModule: () => rendererWasm.default,
	});
	return $typst as TypstSnippet;
}

/**
 * Compiles Typst source to SVG or PDF using an initialized snippet.
 */
export async function compileTypstSnippet(
	snippet: TypstSnippet,
	request: { id: number; mainContent: string; format: TypstCompileFormat },
): Promise<TypstWorkerResponse> {
	if (request.format === 'pdf') {
		const pdf = await snippet.pdf({ mainContent: request.mainContent });
		if (!pdf) {
			throw new Error('Typst did not produce a PDF.');
		}
		const buffer = new ArrayBuffer(pdf.byteLength);
		new Uint8Array(buffer).set(pdf);
		return { id: request.id, type: 'pdf', pdf: buffer };
	}
	const svg = await snippet.svg({ mainContent: request.mainContent });
	return { id: request.id, type: 'svg', svg };
}
