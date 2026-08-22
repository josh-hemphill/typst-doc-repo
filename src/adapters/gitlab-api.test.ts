import { describe, expect, it, vi } from 'vitest';
import {
	createGitlabApi,
	encodeGitlabProjectId,
	GITLAB_TREE_PER_PAGE,
	gitlabApiBaseUrl,
	hasAnotherGitlabTreePage,
	MAX_GITLAB_TREE_PAGES,
	normalizeGitlabOrigin,
} from './gitlab-api.ts';
import { encodeUtf8Base64 } from './utf8-base64.ts';

describe('gitlab origin helpers', () => {
	it('normalizes hosted instance URLs', () => {
		expect(normalizeGitlabOrigin('')).toBe('https://gitlab.com');
		expect(normalizeGitlabOrigin('gitlab.example.com')).toBe('https://gitlab.example.com');
		expect(normalizeGitlabOrigin('https://gitlab.example.com/')).toBe('https://gitlab.example.com');
		expect(normalizeGitlabOrigin('https://gitlab.example.com/api/v4')).toBe('https://gitlab.example.com');
		expect(gitlabApiBaseUrl('gitlab.example.com')).toBe('https://gitlab.example.com/api/v4');
		expect(encodeGitlabProjectId('docs/publish/handbook')).toBe('docs%2Fpublish%2Fhandbook');
		expect(hasAnotherGitlabTreePage(GITLAB_TREE_PER_PAGE)).toBe(true);
		expect(hasAnotherGitlabTreePage(GITLAB_TREE_PER_PAGE - 1)).toBe(false);
	});
});

describe('createGitlabApi', () => {
	it('lists blobs under the workspace root across pages using page length, not x-next-page', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL) => {
			const url = new URL(String(input));
			if (url.searchParams.get('page') === '1') {
				return new Response(JSON.stringify([
					...Array.from({ length: GITLAB_TREE_PER_PAGE - 1 }, (_, index) => ({
						path: `workspace/docs/p1-${index}.md`,
						id: `p1-${index}`,
						type: 'blob',
					})),
					{ path: 'workspace/docs', id: 'tree-1', type: 'tree' },
				]), {
					status: 200,
					headers: { 'x-next-page': '' },
				});
			}
			return new Response(JSON.stringify([
				{ path: 'workspace/typst/rules.typ', id: '3', type: 'blob' },
				{ path: 'README.md', id: '4', type: 'blob' },
			]), {
				status: 200,
				headers: { 'x-next-page': '3' },
			});
		});
		const api = createGitlabApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		const files = await api.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: 'workspace',
		});
		expect(files).toEqual([
			...Array.from({ length: GITLAB_TREE_PER_PAGE - 1 }, (_, index) => ({
				path: `workspace/docs/p1-${index}.md`,
				sha: `p1-${index}`,
				type: 'blob',
			})),
			{ path: 'workspace/typst/rules.typ', sha: '3', type: 'blob' },
		]);
		expect(fetchImpl).toHaveBeenCalledTimes(2);
		expect(String(fetchImpl.mock.calls[0][0])).toContain('https://gitlab.example.com/api/v4/projects/acme%2Fdocs/repository/tree');
	});

	it('stops on a short page even when GitLab still sends x-next-page', async() => {
		const fetchImpl = vi.fn(async() => new Response(JSON.stringify([]), {
			status: 200,
			headers: { 'x-next-page': '2' },
		}));
		const api = createGitlabApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(api.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: '',
		})).resolves.toEqual([]);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});

	it('rejects unbounded GitLab tree pagination', async() => {
		const page = Array.from({ length: GITLAB_TREE_PER_PAGE }, (_, index) => ({
			path: `workspace/f-${index}.md`,
			id: String(index),
			type: 'blob',
		}));
		const fetchImpl = vi.fn(async() => new Response(JSON.stringify(page), { status: 200 }));
		const api = createGitlabApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		await expect(api.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: '',
		})).rejects.toThrow(/page limit/);
		expect(fetchImpl).toHaveBeenCalledTimes(MAX_GITLAB_TREE_PAGES);
	});

	it('calls each GitLab instance origin separately', async() => {
		const fetchImpl = vi.fn(async(_input: RequestInfo | URL) => new Response(JSON.stringify([]), { status: 200 }));
		const api = createGitlabApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
		await api.listWorkspaceFiles({
			origin: 'https://gitlab.com',
			projectPath: 'oss/handbook',
			ref: 'main',
			rootPath: '',
		});
		await api.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: '',
		});
		expect(String(fetchImpl.mock.calls[0][0])).toContain('https://gitlab.com/api/v4/');
		expect(String(fetchImpl.mock.calls[1][0])).toContain('https://gitlab.example.com/api/v4/');
	});

	it('uses a same-origin API root override', async() => {
		const fetchImpl = vi.fn(async(_input: RequestInfo | URL) => new Response(JSON.stringify([]), { status: 200 }));
		const api = createGitlabApi({
			fetchImpl: fetchImpl as unknown as typeof fetch,
			baseUrl: '/gitlab-proxy/api/v4',
		});
		await api.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: '',
		});
		expect(String(fetchImpl.mock.calls[0][0])).toContain('/gitlab-proxy/api/v4/projects/acme%2Fdocs/repository/tree');
	});

	it('reads and writes file contents using last_commit_id', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url.includes('/repository/files/') && (!init || !init.method || init.method === 'GET')) {
				return new Response(JSON.stringify({
					file_path: 'workspace/docs/a.md',
					encoding: 'base64',
					content: encodeUtf8Base64('# Hello'),
					last_commit_id: 'commit-2',
					blob_id: 'blob-1',
				}), { status: 200 });
			}
			return new Response(JSON.stringify({ file_path: 'workspace/docs/a.md' }), { status: 200 });
		});
		const api = createGitlabApi({
			fetchImpl: fetchImpl as unknown as typeof fetch,
			token: 'glpat-secret',
		});
		const file = await api.readFile({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: 'workspace',
		}, 'workspace/docs/a.md');
		expect(file.content).toBe('# Hello');
		expect(file.sha).toBe('commit-2');
		expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({
			headers: expect.objectContaining({ 'PRIVATE-TOKEN': 'glpat-secret' }),
		});
		const written = await api.writeFile({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: 'workspace',
		}, {
			path: 'workspace/docs/a.md',
			content: '# Hello world',
			message: 'Update a.md',
			sha: 'commit-2',
			branch: 'main',
		});
		expect(written.sha).toBe('commit-2');
		const putCall = fetchImpl.mock.calls.find((call) => call[1]?.method === 'PUT');
		expect(putCall).toBeTruthy();
		expect(String(putCall![0])).toContain('repository/files/workspace%2Fdocs%2Fa.md');
		expect(api.joinRoot({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: 'workspace',
		}, 'docs/a.md')).toBe('workspace/docs/a.md');
	});

	it('creates one repository commit for multiple files', async() => {
		const fetchImpl = vi.fn(async(input: RequestInfo | URL, init?: RequestInit) => {
			expect(init?.method).toBe('POST');
			expect(String(input)).toContain('/repository/commits');
			const body = JSON.parse(String(init?.body)) as {
				commit_message: string;
				actions: Array<{ action: string; file_path: string; last_commit_id?: string }>;
			};
			expect(body.commit_message).toBe('Update 2 files from Typst Doc Studio');
			expect(body.actions).toEqual([
				expect.objectContaining({
					action: 'update',
					file_path: 'workspace/docs/a.md',
					encoding: 'base64',
					last_commit_id: 'commit-2',
				}),
				expect.objectContaining({
					action: 'create',
					file_path: 'workspace/docs/new.md',
					encoding: 'base64',
				}),
			]);
			expect(body.actions[1]).not.toHaveProperty('last_commit_id');
			return new Response(JSON.stringify({ id: 'commit-new' }), { status: 201 });
		});
		const api = createGitlabApi({
			fetchImpl: fetchImpl as unknown as typeof fetch,
			token: 'glpat-secret',
		});
		const result = await api.writeCommit!({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: 'workspace',
		}, {
			branch: 'docs-review',
			message: 'Update 2 files from Typst Doc Studio',
			files: [
				{ path: 'workspace/docs/a.md', content: '# Hello world', sha: 'commit-2' },
				{ path: 'workspace/docs/new.md', content: '# New' },
			],
		});
		expect(result.commitSha).toBe('commit-new');
		expect(result.files).toEqual([
			{ path: 'workspace/docs/a.md', sha: 'commit-new' },
			{ path: 'workspace/docs/new.md', sha: 'commit-new' },
		]);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});

	it('surfaces GitLab error payloads and CORS failures', async() => {
		const failing = createGitlabApi({
			fetchImpl: vi.fn(async() => new Response(JSON.stringify({ message: '404 Project Not Found' }), { status: 404 })) as unknown as typeof fetch,
		});
		await expect(failing.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'missing/project',
			ref: 'main',
			rootPath: '',
		})).rejects.toThrow(/404 Project Not Found/);

		const blocked = createGitlabApi({
			fetchImpl: vi.fn(async() => {
				throw new TypeError('Failed to fetch');
			}) as unknown as typeof fetch,
		});
		await expect(blocked.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'acme/docs',
			ref: 'main',
			rootPath: '',
		})).rejects.toThrow(/CORS/);
	});
});
