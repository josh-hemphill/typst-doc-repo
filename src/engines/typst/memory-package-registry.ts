import type { TypstPackagePin } from '../../domain/typst-packages.ts';

export interface TypstPackageSpec {
	namespace: string;
	name: string;
	version: string;
}

export interface WritablePackageAccessModel {
	insertFile: (path: string, data: Uint8Array, mtime: Date) => void;
}

export interface TypstPackageRegistry {
	resolve: (spec: TypstPackageSpec, context?: unknown) => string | undefined;
}

export type VendoredPackageFiles = Map<string, Map<string, Uint8Array>>;

/**
 * Groups a list of vendored files into `{namespace}/{name}/{version}` maps.
 */
export function groupVendoredPackageFiles(
	files: readonly { pin: TypstPackagePin; filePath: string; data: Uint8Array }[],
): VendoredPackageFiles {
	const packages: VendoredPackageFiles = new Map();
	for (const file of files) {
		const key = packageStoreKey(file.pin);
		let packageFiles = packages.get(key);
		if (!packageFiles) {
			packageFiles = new Map();
			packages.set(key, packageFiles);
		}
		packageFiles.set(file.filePath, file.data);
	}
	return packages;
}

/**
 * Resolves `#import "@preview/..."` against in-memory vendored files. Never fetches Universe.
 */
export function createMemoryPackageRegistry(
	packages: VendoredPackageFiles,
	accessModel: WritablePackageAccessModel,
): TypstPackageRegistry {
	const loaded = new Set<string>();
	return {
		resolve(spec) {
			const key = `${spec.namespace}/${spec.name}/${spec.version}`;
			const files = packages.get(key);
			if (!files) {
				return undefined;
			}
			const root = `/@memory/packages/${key}`;
			if (!loaded.has(key)) {
				const mtime = new Date();
				for (const [relativePath, data] of files) {
					accessModel.insertFile(`${root}/${relativePath}`, data, mtime);
				}
				loaded.add(key);
			}
			return root;
		},
	};
}

function packageStoreKey(pin: TypstPackagePin): string {
	return `${pin.namespace}/${pin.name}/${pin.version}`;
}
