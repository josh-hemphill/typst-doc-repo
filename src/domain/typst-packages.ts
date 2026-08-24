export type TypstPackageNamespace = 'preview';

export interface TypstPackagePin {
	namespace: TypstPackageNamespace;
	name: string;
	version: string;
}

export interface PackagePinDiagnostic {
	level: 'error' | 'warning';
	code: string;
	message: string;
	spec?: string;
	path?: string;
}

export interface PackagePinCheckResult {
	ok: boolean;
	diagnostics: PackagePinDiagnostic[];
}

export const TYPST_LANGUAGE_VERSION = '0.15';
export const TYPST_TS_NPM_VERSION = '0.8.0-rc3';

export const STUDIO_PACKAGE_NAMESPACE = 'preview' as const;
export const DOCS_REPO_PACKAGE_ROOT = 'typst/packages';
export const STUDIO_PUBLIC_PACKAGE_ROOT = 'typst-packages';

/**
 * Allowlisted Typst Universe packages dual-vendored into the studio and each docs repo.
 */
export const STUDIO_TYPST_PACKAGES: readonly TypstPackagePin[] = [
	{ namespace: 'preview', name: 'cmarker', version: '0.1.10' },
	{ namespace: 'preview', name: 'mitex', version: '0.2.7' },
	{ namespace: 'preview', name: 'cheq', version: '0.4.0' },
	{ namespace: 'preview', name: 'based', version: '0.2.0' },
];

const PACKAGE_SPEC_RE = /^@([a-z]+)\/([a-z0-9-]+):(\d+\.\d+\.\d+)$/i;
const PACKAGE_RELATIVE_RE = /^preview\/([a-z0-9-]+)\/(\d+\.\d+\.\d+)\/(.+)$/i;
const TYPST_TOML_VERSION_RE = /^\s*version\s*=\s*"(\d+\.\d+\.\d+)"\s*$/m;

/**
 * Formats a package pin as `@namespace/name:version`.
 */
export function formatPackageSpec(pin: TypstPackagePin): string {
	return `@${pin.namespace}/${pin.name}:${pin.version}`;
}

/**
 * Parses `@preview/cmarker:0.1.10` into a pin.
 */
export function parsePackageSpec(raw: string): TypstPackagePin | null {
	const match = PACKAGE_SPEC_RE.exec(raw.trim());
	if (!match) {
		return null;
	}
	const namespace = match[1]?.toLowerCase();
	if (namespace !== 'preview') {
		return null;
	}
	return {
		namespace: 'preview',
		name: match[2] ?? '',
		version: match[3] ?? '',
	};
}

/**
 * Docs-repo directory that native `typst compile --package-path typst/packages` reads.
 */
export function docsRepoPackageDir(pin: TypstPackagePin): string {
	return `${DOCS_REPO_PACKAGE_ROOT}/${pin.namespace}/${pin.name}/${pin.version}`;
}

/**
 * True when a workspace path is inside the vendored package tree.
 */
export function isVendoredTypstPackagePath(path: string): boolean {
	const normalized = path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
	return normalized === DOCS_REPO_PACKAGE_ROOT || normalized.startsWith(`${DOCS_REPO_PACKAGE_ROOT}/`);
}

/**
 * Maps `preview/cmarker/0.1.10/lib.typ` onto a pin plus package-relative file path.
 */
export function parseVendoredPackageFilePath(relativePath: string): { pin: TypstPackagePin; filePath: string } | null {
	const normalized = relativePath.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
	const match = PACKAGE_RELATIVE_RE.exec(normalized);
	if (!match) {
		return null;
	}
	return {
		pin: {
			namespace: 'preview',
			name: match[1] ?? '',
			version: match[2] ?? '',
		},
		filePath: match[3] ?? '',
	};
}

/**
 * Reads the package version from a `typst.toml` body.
 */
export function parseTypstTomlVersion(raw: string): string | null {
	const match = TYPST_TOML_VERSION_RE.exec(raw);
	return match?.[1] ?? null;
}

/**
 * Looks up a pin in the studio allowlist by namespace and name.
 */
export function findStudioPackagePin(namespace: string, name: string): TypstPackagePin | undefined {
	return STUDIO_TYPST_PACKAGES.find((pin) => pin.namespace === namespace && pin.name === name);
}

/**
 * Fails closed when requested pins do not exactly match the studio allowlist.
 *
 * An empty requested list is the legacy v1 workspace: no contract pins yet, so
 * the studio still compiles with its vendored copies.
 */
export function checkRequestedPackagePins(requested: readonly TypstPackagePin[]): PackagePinCheckResult {
	if (requested.length === 0) {
		return { ok: true, diagnostics: [] };
	}
	const diagnostics: PackagePinDiagnostic[] = [];
	const seen = new Set<string>();
	for (const pin of requested) {
		const spec = formatPackageSpec(pin);
		if (seen.has(`${pin.namespace}/${pin.name}`)) {
			diagnostics.push({
				level: 'error',
				code: 'duplicate-package',
				message: `Package ${spec} is listed more than once.`,
				spec,
			});
			continue;
		}
		seen.add(`${pin.namespace}/${pin.name}`);
		if (pin.namespace !== 'preview') {
			diagnostics.push({
				level: 'error',
				code: 'unknown-package-namespace',
				message: `Package ${spec} is not in the preview namespace.`,
				spec,
			});
			continue;
		}
		const allowed = findStudioPackagePin(pin.namespace, pin.name);
		if (!allowed) {
			diagnostics.push({
				level: 'error',
				code: 'unknown-package',
				message: `Package ${spec} is not in the studio allowlist.`,
				spec,
			});
			continue;
		}
		if (allowed.version !== pin.version) {
			diagnostics.push({
				level: 'error',
				code: 'package-pin-mismatch',
				message: `Workspace pins ${spec} but the studio vendors ${formatPackageSpec(allowed)}.`,
				spec,
			});
		}
	}
	for (const allowed of STUDIO_TYPST_PACKAGES) {
		if (seen.has(`${allowed.namespace}/${allowed.name}`)) {
			continue;
		}
		diagnostics.push({
			level: 'error',
			code: 'missing-package-pin',
			message: `Workspace package list is missing required ${formatPackageSpec(allowed)}.`,
			spec: formatPackageSpec(allowed),
		});
	}
	return {
		ok: diagnostics.every((item) => item.level !== 'error'),
		diagnostics,
	};
}

/**
 * Fails closed when a docs-repo `typst/packages` tree does not match the studio pins.
 */
export function checkWorkspacePackageTree(
	files: readonly { path: string; content: string }[],
): PackagePinCheckResult {
	const diagnostics: PackagePinDiagnostic[] = [];
	const tomlByDir = new Map<string, { path: string; content: string }>();
	for (const file of files) {
		if (!isVendoredTypstPackagePath(file.path)) {
			continue;
		}
		const relative = file.path.slice(DOCS_REPO_PACKAGE_ROOT.length).replace(/^\//, '');
		const parsed = parseVendoredPackageFilePath(relative);
		if (!parsed) {
			continue;
		}
		if (parsed.filePath !== 'typst.toml') {
			continue;
		}
		tomlByDir.set(`${parsed.pin.namespace}/${parsed.pin.name}/${parsed.pin.version}`, file);
	}
	if (tomlByDir.size === 0) {
		return { ok: true, diagnostics: [] };
	}
	for (const [dir, file] of tomlByDir) {
		const [namespace, name, version] = dir.split('/');
		const spec = `@${namespace}/${name}:${version}`;
		const allowed = findStudioPackagePin(namespace ?? '', name ?? '');
		if (!allowed) {
			diagnostics.push({
				level: 'error',
				code: 'unknown-package',
				message: `Vendored package ${spec} is not in the studio allowlist.`,
				spec,
				path: file.path,
			});
			continue;
		}
		if (allowed.version !== version) {
			diagnostics.push({
				level: 'error',
				code: 'package-pin-mismatch',
				message: `Workspace vendors ${spec} but the studio vendors ${formatPackageSpec(allowed)}.`,
				spec,
				path: file.path,
			});
			continue;
		}
		const tomlVersion = parseTypstTomlVersion(file.content);
		if (tomlVersion && tomlVersion !== version) {
			diagnostics.push({
				level: 'error',
				code: 'package-toml-mismatch',
				message: `${file.path} declares version ${tomlVersion} under directory ${version}.`,
				spec,
				path: file.path,
			});
		}
	}
	for (const allowed of STUDIO_TYPST_PACKAGES) {
		const key = `${allowed.namespace}/${allowed.name}/${allowed.version}`;
		if (tomlByDir.has(key)) {
			continue;
		}
		const presentOtherVersion = [...tomlByDir.keys()].some((dir) => {
			const [namespace, name] = dir.split('/');
			return namespace === allowed.namespace && name === allowed.name;
		});
		if (presentOtherVersion) {
			continue;
		}
		diagnostics.push({
			level: 'error',
			code: 'missing-vendored-package',
			message: `Docs repo is missing ${docsRepoPackageDir(allowed)}/typst.toml.`,
			spec: formatPackageSpec(allowed),
			path: `${docsRepoPackageDir(allowed)}/typst.toml`,
		});
	}
	return {
		ok: diagnostics.every((item) => item.level !== 'error'),
		diagnostics,
	};
}
