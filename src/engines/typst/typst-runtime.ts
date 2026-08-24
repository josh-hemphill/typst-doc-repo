import type { TypstCompileFormat, TypstWorkerResponse } from './typst-protocol.ts';
import { $typst, MemoryAccessModel } from '@myriaddreamin/typst.ts';
import { TypstSnippet as TypstSnippetHost } from '@myriaddreamin/typst.ts/contrib/snippet';
import { loadStudioVendoredPackages } from './load-vendored-packages.ts';
import { createMemoryPackageRegistry } from './memory-package-registry.ts';

export interface TypstSnippet {
	setCompilerInitOptions: (options: { getModule: () => string | Uint8Array | Promise<string | Uint8Array> }) => void;
	setRendererInitOptions: (options: { getModule: () => string | Uint8Array | Promise<string | Uint8Array> }) => void;
	svg: (input: { mainContent: string }) => Promise<string>;
	pdf: (input: { mainContent: string }) => Promise<Uint8Array | undefined>;
}

/**
 * Loads the Typst 0.15 compiler/renderer WASM and the dual-vendored package tree.
 */
export async function loadTypstSnippet(): Promise<TypstSnippet> {
	const [compilerWasm, rendererWasm, packages] = await Promise.all([
		import('@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url'),
		import('@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url'),
		loadStudioVendoredPackages(),
	]);
	const accessModel = new MemoryAccessModel();
	const registry = createMemoryPackageRegistry(packages, accessModel);
	$typst.use(
		TypstSnippetHost.withAccessModel(accessModel),
		TypstSnippetHost.withPackageRegistry(registry),
	);
	$typst.setCompilerInitOptions({
		getModule: () => compilerWasm.default,
	});
	$typst.setRendererInitOptions({
		getModule: () => rendererWasm.default,
	});
	return $typst;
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
