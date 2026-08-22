import { describe, expect, it, vi } from 'vitest';
import { createGithubApi, decodeUtf8Base64, encodeUtf8Base64 } from './github-api.ts';

describe('github-api encoding', () => {
	it('round-trips unicode text', () => {
		const original = 'Typst — 文档';
		expect(decodeUtf8Base64(encodeUtf8Base64(original))).toBe(original);
	});
});

describe('createGithubApi', () => {
	it('lists blobs under the workspace root', async() => {
		const fetchImpl = vi.fn(async() => new Response(JSON.stringify({
			tree: [
				{ path: 'workspace/docs/a.md', sha: '1', type: 'blob' },
				{ path: 'README.md', sha: '2', type: 'blob' },
				{ path: 'workspace/docs', sha: '3', type: 'tree' },
			],
		}), { status: 200 }));
		const api = createGithubApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		const files = await api.listWorkspaceFiles({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		});
		expect(files).toEqual([{ path: 'workspace/docs/a.md', sha: '1', type: 'blob' }]);
	});

	it('reads and writes file contents', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url.includes('/contents/') && (!init || init.method === undefined || init.method === 'GET')) {
				return new Response(JSON.stringify({
					encoding: 'base64',
					content: encodeUtf8Base64('# Hello'),
					sha: 'abc',
					path: 'workspace/docs/a.md',
				}), { status: 200 });
			}
			return new Response(JSON.stringify({
				content: { sha: 'def', path: 'workspace/docs/a.md' },
			}), { status: 200 });
		});
		const api = createGithubApi({
			fetchImpl: fetchImpl as unknown as typeof fetch,
			token: 'secret',
		});
		const file = await api.readFile({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		}, 'workspace/docs/a.md');
		expect(file.content).toBe('# Hello');
		const written = await api.writeFile({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		}, {
			path: 'workspace/docs/a.md',
			content: '# Hello world',
			message: 'Update a.md',
			sha: 'abc',
			branch: 'main',
		});
		expect(written.sha).toBe('def');
		expect(api.joinRoot({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		}, 'docs/a.md')).toBe('workspace/docs/a.md');
		expect(fetchImpl).toHaveBeenCalled();
	});

	it('surfaces GitHub error payloads', async() => {
		const fetchImpl = vi.fn(async() => new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 }));
		const api = createGithubApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(api.listWorkspaceFiles({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: '',
		})).rejects.toThrow(/Bad credentials/);
	});
});
