#!/usr/bin/env node
/**
 * Fails when production dist JS/CSS gzip sizes exceed the shell budget.
 * Typst/Blockly/Milkdown engine chunks and WASM are reported separately.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const DIST = fileURLToPath(new URL('../dist/assets/', import.meta.url));
const MAX_SINGLE_SHELL_GZIP_KB = 600;
const MAX_TOTAL_SHELL_GZIP_KB = 1200;
const MAX_SINGLE_ENGINE_GZIP_KB = 2500;
const SHELL_NAME_RE = /^(?:index|vuetify|rolldown-runtime)-/;

function listFiles(dirPath, pattern) {
	try {
		return readdirSync(dirPath)
			.filter((name) => pattern.test(name))
			.map((name) => join(dirPath, name));
	}
	catch {
		console.error(`Missing dist assets at ${dirPath}. Run pnpm build first.`);
		process.exit(1);
	}
}

function gzipKiB(filePath) {
	return gzipSync(readFileSync(filePath)).length / 1024;
}

const jsCss = listFiles(DIST, /\.(?:js|css)$/);
const wasm = listFiles(DIST, /\.wasm$/);
const shellOffenders = [];
const engineOffenders = [];
let shellTotal = 0;
let engineTotal = 0;

console.log('Shell JS/CSS:');
for (const filePath of jsCss) {
	const name = basename(filePath);
	const gzipKb = gzipKiB(filePath);
	const isShell = SHELL_NAME_RE.test(name);
	const label = `${name} ${gzipKb.toFixed(1)} KiB gzip`;
	if (!isShell) {
		engineTotal += gzipKb;
		console.log(`  engine  ${label}`);
		if (gzipKb > MAX_SINGLE_ENGINE_GZIP_KB) {
			engineOffenders.push(label);
		}
		continue;
	}
	shellTotal += gzipKb;
	console.log(`  shell   ${label}`);
	if (gzipKb > MAX_SINGLE_SHELL_GZIP_KB) {
		shellOffenders.push(label);
	}
}

console.log(`Shell JS+CSS: ${shellTotal.toFixed(1)} KiB gzip (budget ${MAX_TOTAL_SHELL_GZIP_KB})`);
console.log(`Engine JS+CSS: ${engineTotal.toFixed(1)} KiB gzip (per-chunk budget ${MAX_SINGLE_ENGINE_GZIP_KB})`);

if (wasm.length > 0) {
	console.log('WASM (background-loaded, not in shell budget):');
	for (const filePath of wasm) {
		const raw = readFileSync(filePath);
		console.log(`  ${basename(filePath)} ${(raw.length / 1024 / 1024).toFixed(2)} MiB raw`);
	}
}

if (shellOffenders.length > 0) {
	console.error('Single-asset shell budget exceeded:', shellOffenders.join('; '));
	process.exit(1);
}
if (shellTotal > MAX_TOTAL_SHELL_GZIP_KB) {
	console.error(`Shell gzip budget exceeded (${shellTotal.toFixed(1)} > ${MAX_TOTAL_SHELL_GZIP_KB})`);
	process.exit(1);
}
if (engineOffenders.length > 0) {
	console.error('Engine chunk budget exceeded:', engineOffenders.join('; '));
	process.exit(1);
}
