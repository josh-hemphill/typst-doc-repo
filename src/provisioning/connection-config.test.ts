import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONNECTION_CONFIG, loadConnectionConfig } from './connection-config.ts';

describe('loadConnectionConfig', () => {
	it('returns defaults when connections.json is missing', async() => {
		const root = await mkdtemp(join(tmpdir(), 'tds-config-'));
		try {
			await expect(loadConnectionConfig(root)).resolves.toEqual(DEFAULT_CONNECTION_CONFIG);
		}
		finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	it('merges publisher and GitLab instances over defaults', async() => {
		const root = await mkdtemp(join(tmpdir(), 'tds-config-'));
		try {
			await mkdir(join(root, 'deploy'), { recursive: true });
			await writeFile(join(root, 'deploy', 'connections.json'), JSON.stringify({
				publisher: { prefix: 'abc', optionValuePrefix: 11_111 },
				gitlabInstances: [{
					name: 'work',
					origin: 'https://gitlab.example.com',
					host: 'gitlab.example.com',
					connectionName: 'GitLab work',
				}],
			}));
			const loaded = await loadConnectionConfig(root);
			expect(loaded.publisher.prefix).toBe('abc');
			expect(loaded.publisher.optionValuePrefix).toBe(11_111);
			expect(loaded.publisher.friendlyName).toBe('Typst Doc Studio');
			expect(loaded.gitlabInstances[0]?.connectionName).toBe('GitLab work');
		}
		finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	it('falls back to connections.example.json when connections.json is missing', async() => {
		const root = await mkdtemp(join(tmpdir(), 'tds-config-'));
		try {
			await mkdir(join(root, 'deploy'), { recursive: true });
			await writeFile(join(root, 'deploy', 'connections.example.json'), JSON.stringify({
				gitlabInstances: [{
					name: 'example',
					origin: 'https://gitlab.example.com',
					host: 'gitlab.example.com',
				}],
			}));
			const loaded = await loadConnectionConfig(root);
			expect(loaded.gitlabInstances).toHaveLength(1);
			expect(loaded.publisher.prefix).toBe('tds');
		}
		finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
