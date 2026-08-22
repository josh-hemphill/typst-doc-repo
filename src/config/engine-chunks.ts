/**
 * Names Vite/Rolldown chunks so Typst/Blockly/Milkdown stay out of the eager shell.
 */
const ENGINE_CHUNK_RE = /[/\\](?:blockly|@milkdown|@myriaddreamin)[/\\]/;

/**
 * Returns a manual chunk name, or undefined to keep the module in the default graph.
 *
 * When Code Apps CSP blocks dynamic \`import()\` of engine chunks, pass
 * \`collapseEngines: true\` so engines share one JS file. WASM stays an asset.
 */
export function engineChunkName(id: string, collapseEngines = false): string | undefined {
	if (ENGINE_CHUNK_RE.test(id)) {
		if (collapseEngines) {
			return 'engine';
		}
		if (id.includes('blockly')) {
			return 'engine-blockly';
		}
		if (id.includes('@milkdown')) {
			return 'engine-milkdown';
		}
		return 'engine-typst';
	}
	if (id.includes('vuetify')) {
		return 'vuetify';
	}
	return undefined;
}
