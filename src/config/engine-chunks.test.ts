import { describe, expect, it } from 'vitest';
import { engineChunkName } from './engine-chunks.ts';

describe('engineChunkName', () => {
	it('keeps Typst, Blockly, and Milkdown out of the shell', () => {
		expect(engineChunkName('/node_modules/blockly/blockly.js')).toBe('engine-blockly');
		expect(engineChunkName('/node_modules/@milkdown/crepe/lib.js')).toBe('engine-milkdown');
		expect(engineChunkName('/node_modules/@myriaddreamin/typst.ts/index.js')).toBe('engine-typst');
		expect(engineChunkName('/node_modules/vuetify/lib.js')).toBe('vuetify');
		expect(engineChunkName('/src/stores/workspace.ts')).toBeUndefined();
	});

	it('collapses engines into one chunk when CSP blocks dynamic import', () => {
		expect(engineChunkName('/node_modules/blockly/blockly.js', true)).toBe('engine');
		expect(engineChunkName('/node_modules/@milkdown/crepe/lib.js', true)).toBe('engine');
		expect(engineChunkName('/node_modules/@myriaddreamin/typst.ts/index.js', true)).toBe('engine');
		expect(engineChunkName('/node_modules/vuetify/lib.js', true)).toBe('vuetify');
	});
});
