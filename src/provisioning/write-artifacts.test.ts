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
			expect(paths.solutionPath).toContain('SOLUTION.md');
			const solution = await readFile(paths.solutionPath, 'utf8');
			expect(solution).toContain('Unmanaged solution');
			expect(solution).toContain('No GitLab instances');
			expect(solution).toContain('--managed false');
			const manifest = JSON.parse(await readFile(paths.manifestPath, 'utf8')) as { unmanaged: boolean };
			expect(manifest.unmanaged).toBe(true);
		}
		finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	it('copies the GitLab connector OpenAPI into the generated solution folder', async() => {
		const root = await mkdtemp(join(tmpdir(), 'tds-provision-'));
		try {
			const connectorDir = join(root, 'deploy', 'connectors', 'gitlab-repository');
			await mkdir(connectorDir, { recursive: true });
			await writeFile(join(root, 'deploy', 'connections.json'), JSON.stringify({
				gitlabInstances: [{
					name: 'gitlab.com',
					origin: 'https://gitlab.com',
					host: 'gitlab.com',
					connectionName: 'GitLab.com',
				}],
			}));
			await writeFile(join(connectorDir, 'apiDefinition.swagger.json'), '{"swagger":"2.0"}');
			const paths = await writeProvisionArtifacts(root);
			const copied = await readFile(join(root, 'deploy', 'generated', 'solution', 'connectors', 'gitlab-repository', 'apiDefinition.swagger.json'), 'utf8');
			expect(copied).toContain('swagger');
			const reference = await readFile(join(root, 'deploy', 'generated', 'solution', 'connectionreferences', 'tds_gl_gitlab_com.json'), 'utf8');
			expect(reference).toContain('"embedWithAppUsers": false');
			expect(paths.manifestPath).toContain('solution-manifest.json');
		}
		finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	it('writes one connection-reference template per GitLab host when slugs collide', async() => {
		const root = await mkdtemp(join(tmpdir(), 'tds-provision-'));
		try {
			await mkdir(join(root, 'deploy'), { recursive: true });
			await writeFile(join(root, 'deploy', 'connections.json'), JSON.stringify({
				gitlabInstances: [
					{
						name: 'dot',
						origin: 'https://gitlab.com',
						host: 'gitlab.com',
						connectionName: 'GitLab dot',
					},
					{
						name: 'dash',
						origin: 'https://gitlab-com',
						host: 'gitlab-com',
						connectionName: 'GitLab dash',
					},
				],
			}));
			const paths = await writeProvisionArtifacts(root);
			const manifest = JSON.parse(await readFile(paths.manifestPath, 'utf8')) as {
				connectionReferences: Array<{ logicalName: string; originHost: string }>;
			};
			expect(manifest.connectionReferences).toHaveLength(2);
			const names = manifest.connectionReferences.map((item) => item.logicalName);
			expect(new Set(names).size).toBe(2);
			const written = await Promise.all(names.map(async(name) => {
				const body = await readFile(join(root, 'deploy', 'generated', 'solution', 'connectionreferences', `${name}.json`), 'utf8');
				return JSON.parse(body) as { originHost: string };
			}));
			expect(written.map((item) => item.originHost).sort()).toEqual(['gitlab-com', 'gitlab.com']);
		}
		finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
