import type { VendoredPackageFiles } from './memory-package-registry.ts';
import { parseVendoredPackageFilePath } from '../../domain/typst-packages.ts';
import { groupVendoredPackageFiles } from './memory-package-registry.ts';

const vendoredPackageUrls: Record<string, string> = import.meta.glob(
	'../../../public/typst-packages/**/*',
	{
		query: '?url',
		import: 'default',
		eager: true,
	},
);

/**
 * Fetches the dual-vendored studio package tree. Never talks to packages.typst.org.
 */
export async function loadStudioVendoredPackages(): Promise<VendoredPackageFiles> {
	const files = await Promise.all(Object.entries(vendoredPackageUrls).map(async([globKey, url]) => {
		const relative = toPackageRelativePath(globKey);
		const parsed = relative ? parseVendoredPackageFilePath(relative) : null;
		if (!parsed) {
			return null;
		}
		const response = await fetch(url);
		if (!response.ok) {
			throw new Error(`Failed to load vendored Typst package file ${relative} (${response.status}).`);
		}
		return {
			pin: parsed.pin,
			filePath: parsed.filePath,
			data: new Uint8Array(await response.arrayBuffer()),
		};
	}));
	const loaded = files.filter((file) => file !== null);
	if (loaded.length === 0) {
		throw new Error('Studio Typst packages are missing. Run pnpm vendor:typst-packages.');
	}
	return groupVendoredPackageFiles(loaded);
}

function toPackageRelativePath(globKey: string): string | null {
	const normalized = globKey.replaceAll('\\', '/');
	const marker = '/public/typst-packages/';
	const index = normalized.lastIndexOf(marker);
	if (index < 0) {
		return null;
	}
	return normalized.slice(index + marker.length);
}
