/**
 * Compiles a cmarker document with the 0.8 / Typst 0.15 WASM compiler and
 * dual-vendored packages. Fails if Universe fetch would be required.
 */
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { $typst, MemoryAccessModel } from '@myriaddreamin/typst.ts';
import { TypstSnippet } from '@myriaddreamin/typst.ts/contrib/snippet';
import { parseVendoredPackageFilePath, STUDIO_TYPST_PACKAGES } from '../src/domain/typst-packages.ts';
import { createMemoryPackageRegistry, groupVendoredPackageFiles } from '../src/engines/typst/memory-package-registry.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const packageRoot = join(repoRoot, 'public', 'typst-packages');
const compilerWasmPath = join(
	repoRoot,
	'node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm',
);
const rendererWasmPath = join(
	repoRoot,
	'node_modules/@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm',
);

const SPIKE_SOURCE = `#set page(width: 12cm, height: auto, margin: 6mm)
#import "@preview/cmarker:0.1.10": render
#import "@preview/mitex:0.2.7": mitex

= Typst 0.15 package spike

#render("Hello **cmarker**. Inline math later.")

#mitex(\`E = mc^2\`)
`;

async function listFiles(dirPath: string): Promise<string[]> {
	const entries = await readdir(dirPath, { withFileTypes: true, recursive: true });
	return entries
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath ?? dirPath, entry.name));
}

async function loadVendoredFiles() {
	const paths = await listFiles(packageRoot);
	const files = await Promise.all(paths.map(async(filePath) => {
		const relativePath = relative(packageRoot, filePath).replaceAll('\\', '/');
		const parsed = parseVendoredPackageFilePath(relativePath);
		if (!parsed) {
			return null;
		}
		return {
			pin: parsed.pin,
			filePath: parsed.filePath,
			data: await readFile(filePath),
		};
	}));
	const loaded = files.filter((file) => file !== null);
	if (loaded.length === 0) {
		throw new Error(`No vendored packages under ${packageRoot}. Run pnpm vendor:typst-packages.`);
	}
	return groupVendoredPackageFiles(loaded);
}

async function main(): Promise<void> {
	const packages = await loadVendoredFiles();
	for (const pin of STUDIO_TYPST_PACKAGES) {
		const key = `${pin.namespace}/${pin.name}/${pin.version}`;
		if (!packages.has(key)) {
			throw new Error(`Missing vendored package ${key}`);
		}
	}
	const accessModel = new MemoryAccessModel();
	const registry = createMemoryPackageRegistry(packages, accessModel);
	$typst.use(
		TypstSnippet.withAccessModel(accessModel),
		TypstSnippet.withPackageRegistry(registry),
	);
	$typst.setCompilerInitOptions({
		getModule: async() => new Uint8Array(await readFile(compilerWasmPath)),
	});
	$typst.setRendererInitOptions({
		getModule: async() => new Uint8Array(await readFile(rendererWasmPath)),
	});
	const svg = await $typst.svg({ mainContent: SPIKE_SOURCE });
	if (!svg.includes('<svg') || svg.length < 200) {
		throw new Error(`Typst 0.15 spike did not produce SVG (length ${svg.length}).`);
	}
	if (/packages\.typst\.org|failed to download|unknown package/i.test(svg)) {
		throw new Error('Typst 0.15 spike looks like it tried to fetch Universe packages.');
	}
	const pdf = await $typst.pdf({ mainContent: SPIKE_SOURCE });
	if (!pdf || pdf.byteLength < 200) {
		throw new Error('Typst 0.15 spike did not produce a PDF.');
	}
	const pdfHeader = String.fromCharCode(...pdf.slice(0, 5));
	if (pdfHeader !== '%PDF-') {
		throw new Error(`Typst 0.15 spike PDF header was ${JSON.stringify(pdfHeader)}.`);
	}
	console.log(`Typst 0.15 package spike ok: svg=${svg.length}B pdf=${pdf.byteLength}B`);
}

await main();
