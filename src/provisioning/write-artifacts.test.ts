import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeProvisionArtifacts } from './write-artifacts.ts';

describe('writeProvisionArtifacts', () => {
	it('writes SCHEMA and security-role markdown for the publisher prefix', async() => {
		const root = await mkdtemp(join(tmpdir(), 'tds-provision-'));
		try {
			await mkdir(join(root, 'deploy'), { recursive: true });
			await writeFile(join(root, 'deploy', 'connections.json'), JSON.stringify({
				publisher: {
					uniqueName: 'abcstudio',
					friendlyName: 'ABC Studio',
					prefix: 'abc',
					optionValuePrefix: 11_111,
				},
			}));
			const paths = await writeProvisionArtifacts(root);
			const schema = await readFile(paths.schemaPath, 'utf8');
			const roles = await readFile(paths.rolesPath, 'utf8');
			expect(schema).toContain('abc_workspacerecent');
			expect(schema).toContain('abc_sourcekey');
			expect(roles).toContain('Typst Doc Studio User');
		}
		finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
