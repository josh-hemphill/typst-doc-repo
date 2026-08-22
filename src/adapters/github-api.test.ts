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

	it('retries a truncated recursive tree against the workspace prefix', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes('/git/trees/main?recursive=1')) {
				return new Response(JSON.stringify({
					truncated: true,
					tree: [{ path: 'README.md', sha: 'root', type: 'blob' }],
				}), { status: 200 });
			}
			if (url.endsWith('/git/trees/main') || url.endsWith('/git/trees/main?')) {
				return new Response(JSON.stringify({
					tree: [{ path: 'workspace', sha: 'ws-tree', type: 'tree' }],
				}), { status: 200 });
			}
			if (url.includes('/git/trees/ws-tree?recursive=1')) {
				return new Response(JSON.stringify({
					truncated: false,
					tree: [
						{ path: 'docs/a.md', sha: '1', type: 'blob' },
						{ path: 'docs', sha: 'dir', type: 'tree' },
					],
				}), { status: 200 });
			}
			return new Response(JSON.stringify({ message: url }), { status: 404 });
		});
		const api = createGithubApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(api.listWorkspaceFiles({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		})).resolves.toEqual([{ path: 'workspace/docs/a.md', sha: '1', type: 'blob' }]);
	});

	it('creates one Git Data commit for multiple files', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? 'GET';
			if (url.includes('/git/ref/heads/main') && method === 'GET') {
				return new Response(JSON.stringify({ object: { sha: 'parent-commit' } }), { status: 200 });
			}
			if (url.includes('/git/commits/parent-commit') && method === 'GET') {
				return new Response(JSON.stringify({ tree: { sha: 'base-tree' } }), { status: 200 });
			}
			if (url.includes('/git/trees/base-tree?recursive=1') && method === 'GET') {
				return new Response(JSON.stringify({
					truncated: false,
					tree: [
						{ path: 'workspace/docs/a.md', sha: 'old-md', type: 'blob' },
						{ path: 'workspace/typst/rules.typ', sha: 'old-typ', type: 'blob' },
					],
				}), { status: 200 });
			}
			if (url.endsWith('/git/blobs') && method === 'POST') {
				const body = JSON.parse(String(init?.body)) as { content: string };
				return new Response(JSON.stringify({
					sha: body.content === '# Hello' ? 'blob-md' : 'blob-typ',
				}), { status: 201 });
			}
			if (url.endsWith('/git/trees') && method === 'POST') {
				const body = JSON.parse(String(init?.body)) as { tree: Array<{ path: string; sha?: string; content?: string }> };
				expect(body.tree.map((entry) => entry.path)).toEqual([
					'workspace/docs/a.md',
					'workspace/typst/rules.typ',
				]);
				expect(body.tree.map((entry) => entry.sha)).toEqual(['blob-md', 'blob-typ']);
				expect(body.tree.every((entry) => entry.content === undefined)).toBe(true);
				return new Response(JSON.stringify({
					sha: 'new-tree',
					tree: [],
				}), { status: 201 });
			}
			if (url.endsWith('/git/commits') && method === 'POST') {
				return new Response(JSON.stringify({ sha: 'new-commit' }), { status: 201 });
			}
			if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
				const body = JSON.parse(String(init?.body)) as { sha: string; force: boolean };
				expect(body).toEqual({ sha: 'new-commit', force: false });
				return new Response(JSON.stringify({ object: { sha: 'new-commit' } }), { status: 200 });
			}
			return new Response(JSON.stringify({ message: `${method} ${url}` }), { status: 404 });
		});
		const api = createGithubApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		const result = await api.writeCommit!({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		}, {
			branch: 'main',
			message: 'Update 2 files from Typst Doc Studio',
			files: [
				{ path: 'workspace/docs/a.md', content: '# Hello', sha: 'old-md' },
				{ path: 'workspace/typst/rules.typ', content: '#set page', sha: 'old-typ' },
			],
		});
		expect(result.commitSha).toBe('new-commit');
		expect(result.files).toEqual([
			{ path: 'workspace/docs/a.md', sha: 'blob-md' },
			{ path: 'workspace/typst/rules.typ', sha: 'blob-typ' },
		]);
		expect(fetchImpl.mock.calls.filter((call) => call[1]?.method === 'PUT')).toHaveLength(0);
		expect(fetchImpl.mock.calls.filter((call) => String(call[0]).endsWith('/git/blobs'))).toHaveLength(2);
	});

	it('rejects writeCommit when a loaded blob SHA no longer matches the tip', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? 'GET';
			if (url.includes('/git/ref/heads/main') && method === 'GET') {
				return new Response(JSON.stringify({ object: { sha: 'parent-commit' } }), { status: 200 });
			}
			if (url.includes('/git/commits/parent-commit') && method === 'GET') {
				return new Response(JSON.stringify({ tree: { sha: 'base-tree' } }), { status: 200 });
			}
			if (url.includes('/git/trees/base-tree?recursive=1') && method === 'GET') {
				return new Response(JSON.stringify({
					truncated: false,
					tree: [{ path: 'workspace/docs/a.md', sha: 'newer-md', type: 'blob' }],
				}), { status: 200 });
			}
			return new Response(JSON.stringify({ message: `${method} ${url}` }), { status: 404 });
		});
		const api = createGithubApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(api.writeCommit!({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		}, {
			branch: 'main',
			message: 'Update a.md from Typst Doc Studio',
			files: [{ path: 'workspace/docs/a.md', content: '# Stale', sha: 'old-md' }],
		})).rejects.toThrow(/GitHub API 409/);
		expect(fetchImpl.mock.calls.some((call) => call[1]?.method === 'POST')).toBe(false);
		expect(fetchImpl.mock.calls.some((call) => call[1]?.method === 'PATCH')).toBe(false);
	});

	it('rejects writeCommit create when the path already exists', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? 'GET';
			if (url.includes('/git/ref/heads/main') && method === 'GET') {
				return new Response(JSON.stringify({ object: { sha: 'parent-commit' } }), { status: 200 });
			}
			if (url.includes('/git/commits/parent-commit') && method === 'GET') {
				return new Response(JSON.stringify({ tree: { sha: 'base-tree' } }), { status: 200 });
			}
			if (url.includes('/git/trees/base-tree?recursive=1') && method === 'GET') {
				return new Response(JSON.stringify({
					truncated: false,
					tree: [{ path: 'workspace/docs/new.md', sha: 'existing', type: 'blob' }],
				}), { status: 200 });
			}
			return new Response(JSON.stringify({ message: `${method} ${url}` }), { status: 404 });
		});
		const api = createGithubApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(api.writeCommit!({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		}, {
			branch: 'main',
			message: 'Update new.md from Typst Doc Studio',
			files: [{ path: 'workspace/docs/new.md', content: '# New' }],
		})).rejects.toThrow(/GitHub API 409/);
		expect(fetchImpl.mock.calls.some((call) => call[1]?.method === 'PATCH')).toBe(false);
	});

	it('walks a truncated parent tree to compare blob SHAs', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? 'GET';
			if (url.includes('/git/ref/heads/main') && method === 'GET') {
				return new Response(JSON.stringify({ object: { sha: 'parent-commit' } }), { status: 200 });
			}
			if (url.includes('/git/commits/parent-commit') && method === 'GET') {
				return new Response(JSON.stringify({ tree: { sha: 'base-tree' } }), { status: 200 });
			}
			if (url.includes('/git/trees/base-tree?recursive=1') && method === 'GET') {
				return new Response(JSON.stringify({
					truncated: true,
					tree: [{ path: 'README.md', sha: 'root', type: 'blob' }],
				}), { status: 200 });
			}
			if (url.endsWith('/git/trees/base-tree') && method === 'GET') {
				return new Response(JSON.stringify({
					tree: [{ path: 'workspace', sha: 'ws-tree', type: 'tree' }],
				}), { status: 200 });
			}
			if (url.endsWith('/git/trees/ws-tree') && method === 'GET') {
				return new Response(JSON.stringify({
					tree: [{ path: 'docs', sha: 'docs-tree', type: 'tree' }],
				}), { status: 200 });
			}
			if (url.endsWith('/git/trees/docs-tree') && method === 'GET') {
				return new Response(JSON.stringify({
					tree: [{ path: 'a.md', sha: 'old-md', type: 'blob' }],
				}), { status: 200 });
			}
			if (url.endsWith('/git/blobs') && method === 'POST') {
				return new Response(JSON.stringify({ sha: 'blob-md' }), { status: 201 });
			}
			if (url.endsWith('/git/trees') && method === 'POST') {
				return new Response(JSON.stringify({ sha: 'new-tree', truncated: true, tree: [] }), { status: 201 });
			}
			if (url.endsWith('/git/commits') && method === 'POST') {
				return new Response(JSON.stringify({ sha: 'new-commit' }), { status: 201 });
			}
			if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
				return new Response(JSON.stringify({ object: { sha: 'new-commit' } }), { status: 200 });
			}
			return new Response(JSON.stringify({ message: `${method} ${url}` }), { status: 404 });
		});
		const api = createGithubApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		const result = await api.writeCommit!({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: 'workspace',
		}, {
			branch: 'main',
			message: 'Update a.md from Typst Doc Studio',
			files: [{ path: 'workspace/docs/a.md', content: '# Hello', sha: 'old-md' }],
		});
		expect(result).toEqual({
			commitSha: 'new-commit',
			files: [{ path: 'workspace/docs/a.md', sha: 'blob-md' }],
		});
	});

	it('throws when a truncated tree cannot be narrowed', async() => {
		const fetchImpl = vi.fn(async() => new Response(JSON.stringify({
			truncated: true,
			tree: [],
		}), { status: 200 }));
		const api = createGithubApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(api.listWorkspaceFiles({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: '',
		})).rejects.toThrow(/truncated/);
	});

	it('maps fetch TypeError to a CORS sentence', async() => {
		const api = createGithubApi({
			fetchImpl: vi.fn(async() => {
				throw new TypeError('Failed to fetch');
			}) as unknown as typeof fetch,
		});
		await expect(api.listWorkspaceFiles({
			owner: 'acme',
			repo: 'docs',
			ref: 'main',
			rootPath: '',
		})).rejects.toThrow(/CORS/);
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
