import { describe, expect, it } from 'vitest';
import { createMemoryPackageRegistry, groupVendoredPackageFiles } from './memory-package-registry.ts';

describe('memory package registry', () => {
	it('inserts vendored files under /@memory and returns that root', () => {
		const inserted: Array<{ path: string; bytes: number }> = [];
		const packages = groupVendoredPackageFiles([{
			pin: { namespace: 'preview', name: 'cmarker', version: '0.1.10' },
			filePath: 'lib.typ',
			data: new TextEncoder().encode('#let render() = []'),
		}]);
		const registry = createMemoryPackageRegistry(packages, {
			insertFile(path, data) {
				inserted.push({ path, bytes: data.byteLength });
			},
		});
		const root = registry.resolve({ namespace: 'preview', name: 'cmarker', version: '0.1.10' });
		expect(root).toBe('/@memory/packages/preview/cmarker/0.1.10');
		expect(inserted).toEqual([{
			path: '/@memory/packages/preview/cmarker/0.1.10/lib.typ',
			bytes: new TextEncoder().encode('#let render() = []').byteLength,
		}]);
		expect(registry.resolve({ namespace: 'preview', name: 'cmarker', version: '0.1.9' })).toBeUndefined();
		registry.resolve({ namespace: 'preview', name: 'cmarker', version: '0.1.10' });
		expect(inserted).toHaveLength(1);
	});
});
