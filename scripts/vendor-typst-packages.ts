/**
 * Downloads allowlisted Typst Universe packages into the studio public tree
 * and the sample docs-repo tree. Never run this at app runtime.
 */
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUDIO_TYPST_PACKAGES } from '../src/domain/typst-packages.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const studioRoot = join(repoRoot, 'public', 'typst-packages');
const docsRoot = join(repoRoot, 'workspace', 'typst', 'packages');

async function main(): Promise<void> {
	const staging = await mkdtemp(join(tmpdir(), 'typst-packages-'));
	try {
		for (const pin of STUDIO_TYPST_PACKAGES) {
			const archiveName = `${pin.name}-${pin.version}.tar.gz`;
			const url = `https://packages.typst.org/${pin.namespace}/${archiveName}`;
			const archivePath = join(staging, archiveName);
			const extractDir = join(staging, pin.name, pin.version);
			await mkdir(extractDir, { recursive: true });
			console.log(`Downloading ${url}`);
			const response = await fetch(url);
			if (!response.ok) {
				throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
			}
			const bytes = Buffer.from(await response.arrayBuffer());
			await writeFile(archivePath, bytes);
			const extracted = spawnSync('tar', ['-xzf', archivePath, '-C', extractDir], { encoding: 'utf8' });
			if (extracted.status !== 0) {
				throw new Error(`tar failed for ${archiveName}: ${extracted.stderr}`);
			}
			const destinations = [
				join(studioRoot, pin.namespace, pin.name, pin.version),
				join(docsRoot, pin.namespace, pin.name, pin.version),
			];
			for (const destination of destinations) {
				await rm(destination, { recursive: true, force: true });
				await mkdir(dirname(destination), { recursive: true });
				await cp(extractDir, destination, { recursive: true });
				console.log(`Wrote ${destination}`);
			}
		}
	}
	finally {
		await rm(staging, { recursive: true, force: true });
	}
}

await main();
