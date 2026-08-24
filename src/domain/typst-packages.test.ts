import { describe, expect, it } from 'vitest';
import {
	checkRequestedPackagePins,
	checkWorkspacePackageTree,
	docsRepoPackageDir,
	formatPackageSpec,
	isVendoredTypstPackagePath,
	parsePackageSpec,
	parseTypstTomlVersion,
	parseVendoredPackageFilePath,
	STUDIO_TYPST_PACKAGES,
} from './typst-packages.ts';

describe('typst package pins', () => {
	it('parses and formats allowlisted specs', () => {
		expect(parsePackageSpec('@preview/cmarker:0.1.10')).toEqual({
			namespace: 'preview',
			name: 'cmarker',
			version: '0.1.10',
		});
		expect(parsePackageSpec('@local/cmarker:0.1.10')).toBeNull();
		expect(formatPackageSpec(STUDIO_TYPST_PACKAGES[0])).toBe('@preview/cmarker:0.1.10');
		expect(docsRepoPackageDir(STUDIO_TYPST_PACKAGES[0])).toBe('typst/packages/preview/cmarker/0.1.10');
	});

	it('maps vendored file paths and typst.toml versions', () => {
		expect(parseVendoredPackageFilePath('preview/based/0.2.0/src/lib.typ')).toEqual({
			pin: { namespace: 'preview', name: 'based', version: '0.2.0' },
			filePath: 'src/lib.typ',
		});
		expect(isVendoredTypstPackagePath('typst/packages/preview/cmarker/0.1.10/lib.typ')).toBe(true);
		expect(isVendoredTypstPackagePath('typst/rules.typ')).toBe(false);
		expect(parseTypstTomlVersion('[package]\nversion = "0.4.0"\n')).toBe('0.4.0');
	});

	it('accepts an empty requested list for legacy workspaces', () => {
		expect(checkRequestedPackagePins([])).toEqual({ ok: true, diagnostics: [] });
	});

	it('accepts the exact studio allowlist', () => {
		const result = checkRequestedPackagePins([...STUDIO_TYPST_PACKAGES]);
		expect(result.ok).toBe(true);
		expect(result.diagnostics).toEqual([]);
	});

	it('fails closed on version drift, unknown packages, and missing pins', () => {
		const mismatch = checkRequestedPackagePins([
			{ namespace: 'preview', name: 'cmarker', version: '0.1.9' },
			{ namespace: 'preview', name: 'mitex', version: '0.2.7' },
			{ namespace: 'preview', name: 'cheq', version: '0.4.0' },
			{ namespace: 'preview', name: 'based', version: '0.2.0' },
		]);
		expect(mismatch.ok).toBe(false);
		expect(mismatch.diagnostics.some((item) => item.code === 'package-pin-mismatch')).toBe(true);

		const unknown = checkRequestedPackagePins([
			...STUDIO_TYPST_PACKAGES,
			{ namespace: 'preview', name: 'cetz', version: '0.3.4' },
		]);
		expect(unknown.diagnostics.some((item) => item.code === 'unknown-package')).toBe(true);

		const missing = checkRequestedPackagePins(STUDIO_TYPST_PACKAGES.slice(0, 1));
		expect(missing.diagnostics.some((item) => item.code === 'missing-package-pin')).toBe(true);
	});

	it('fails closed when a docs-repo package tree drifts from the studio pins', () => {
		const files = STUDIO_TYPST_PACKAGES.map((pin) => ({
			path: `${docsRepoPackageDir(pin)}/typst.toml`,
			content: `[package]\nversion = "${pin.version}"\n`,
		}));
		expect(checkWorkspacePackageTree(files).ok).toBe(true);

		const drifted = [
			{
				path: 'typst/packages/preview/cmarker/0.1.9/typst.toml',
				content: '[package]\nversion = "0.1.9"\n',
			},
			...files.filter((file) => !file.path.includes('/cmarker/')),
		];
		const result = checkWorkspacePackageTree(drifted);
		expect(result.ok).toBe(false);
		expect(result.diagnostics.some((item) => item.code === 'package-pin-mismatch')).toBe(true);
	});
});
