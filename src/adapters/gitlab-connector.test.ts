import type { GitlabCommitFileBody, GitlabConnectorService } from './gitlab-connector.ts';
import { describe, expect, it, vi } from 'vitest';
import { REMOTE_DENIED_MESSAGE, REMOTE_NOT_FOUND_MESSAGE } from '@/domain/remote-error.ts';
import {
	GITLAB_TREE_PER_PAGE,
	MAX_GITLAB_TREE_PAGES,
} from './gitlab-api.ts';
import {
	createGitlabConnectorRemote,
	isGitlabConnectorService,
	unwrapConnectorPayload,
} from './gitlab-connector.ts';
import { encodeUtf8Base64 } from './utf8-base64.ts';

const gitlabRef = {
	origin: 'https://gitlab.example.com',
	projectPath: 'group/sub/project',
	ref: 'main',
	rootPath: 'workspace',
};

function blob(path: string, id: string) {
	return { path, id, type: 'blob' as const };
}

describe('gitlab connector wrapper', () => {
	it('rejects values that are not generated connector clients', () => {
		expect(isGitlabConnectorService(null)).toBe(false);
		expect(isGitlabConnectorService({})).toBe(false);
		expect(unwrapConnectorPayload({ data: [1] })).toEqual([1]);
		expect(unwrapConnectorPayload([1])).toEqual([1]);
	});

	it('pages by raw length, keeps paths unencoded, and unwraps { data }', async() => {
		const ListTree = vi.fn(async(
			projectId: string,
			_ref: string,
			path: string | undefined,
			_recursive: boolean | undefined,
			perPage: number | undefined,
			page: number | undefined,
		) => {
			expect(projectId).toBe('group/sub/project');
			expect(path).toBe('workspace');
			expect(perPage).toBe(GITLAB_TREE_PER_PAGE);
			if (page === 1) {
				return {
					data: [
						...Array.from({ length: GITLAB_TREE_PER_PAGE - 1 }, (_, index) => blob(`workspace/docs/p1-${index}.md`, `p1-${index}`)),
						{ path: 'workspace/docs', id: 'tree-1', type: 'tree' },
					],
				};
			}
			return [
				blob('workspace/typst/rules.typ', '3'),
				blob('README.md', '4'),
			];
		});
		const client: GitlabConnectorService = {
			ListTree,
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		const remote = createGitlabConnectorRemote(client);
		const files = await remote.listWorkspaceFiles(gitlabRef);
		expect(files).toEqual([
			...Array.from({ length: GITLAB_TREE_PER_PAGE - 1 }, (_, index) => ({
				path: `workspace/docs/p1-${index}.md`,
				sha: `p1-${index}`,
			})),
			{ path: 'workspace/typst/rules.typ', sha: '3' },
		]);
		expect(ListTree).toHaveBeenCalledTimes(2);
	});

	it('stops on a short page and rejects unbounded paging', async() => {
		const short: GitlabConnectorService = {
			ListTree: vi.fn(async() => []),
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		await expect(createGitlabConnectorRemote(short).listWorkspaceFiles(gitlabRef)).resolves.toEqual([]);
		expect(short.ListTree).toHaveBeenCalledTimes(1);

		const fullPage = Array.from({ length: GITLAB_TREE_PER_PAGE }, (_, index) => blob(`workspace/f-${index}.md`, String(index)));
		const unbounded: GitlabConnectorService = {
			ListTree: vi.fn(async() => fullPage),
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		await expect(createGitlabConnectorRemote(unbounded).listWorkspaceFiles({
			...gitlabRef,
			rootPath: '',
		})).rejects.toThrow(/page limit/);
		expect(unbounded.ListTree).toHaveBeenCalledTimes(MAX_GITLAB_TREE_PAGES);
	});

	it('reads text via GetFile and writes with PUT vs POST', async() => {
		const GetFile = vi.fn(async(projectId: string, filePath: string) => {
			expect(projectId).toBe('group/sub/project');
			expect(filePath).toBe('workspace/docs/a.md');
			return {
				data: {
					file_path: 'workspace/docs/a.md',
					encoding: 'base64',
					content: encodeUtf8Base64('# Hello'),
					last_commit_id: 'commit-2',
					blob_id: 'blob-1',
				},
			};
		});
		const PutFile = vi.fn(async(_projectId: string, _filePath: string, _body: GitlabCommitFileBody) => ({ data: {} }));
		const PostFile = vi.fn(async(_projectId: string, _filePath: string, _body: GitlabCommitFileBody) => ({ data: {} }));
		const client: GitlabConnectorService = {
			ListTree: vi.fn(),
			GetFile,
			PutFile,
			PostFile,
		};
		const remote = createGitlabConnectorRemote(client);
		const file = await remote.readFile(gitlabRef, 'workspace/docs/a.md');
		expect(file.content).toBe('# Hello');
		expect(file.sha).toBe('commit-2');

		await remote.writeFile(gitlabRef, {
			path: 'workspace/docs/a.md',
			content: '# Hello world',
			message: 'Update a.md',
			sha: 'commit-2',
			branch: 'main',
		});
		expect(PutFile).toHaveBeenCalledTimes(1);
		expect(PostFile).not.toHaveBeenCalled();
		expect(PutFile.mock.calls[0]?.[2]).toMatchObject({
			branch: 'main',
			encoding: 'base64',
			last_commit_id: 'commit-2',
		});

		await remote.writeFile(gitlabRef, {
			path: 'workspace/docs/a.md',
			content: '# New',
			message: 'Create a.md',
			branch: 'main',
		});
		expect(PostFile).toHaveBeenCalledTimes(1);
		expect(PostFile.mock.calls[0]?.[2]).not.toHaveProperty('last_commit_id');
	});

	it('maps connector ACL failures to the GitLab denied sentence', async() => {
		const denied: GitlabConnectorService = {
			ListTree: vi.fn(async() => {
				throw Object.assign(new Error('Forbidden'), { status: 403 });
			}),
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		await expect(createGitlabConnectorRemote(denied).listWorkspaceFiles(gitlabRef))
			.rejects
			.toThrow(REMOTE_DENIED_MESSAGE);

		const missing: GitlabConnectorService = {
			ListTree: vi.fn(async() => {
				throw Object.assign(new Error('Not Found'), { status: 404 });
			}),
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		await expect(createGitlabConnectorRemote(missing).listWorkspaceFiles(gitlabRef))
			.rejects
			.toThrow(REMOTE_NOT_FOUND_MESSAGE);

		const odd: GitlabConnectorService = {
			ListTree: vi.fn(async() => ({ data: { not: 'an array' } })),
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		await expect(createGitlabConnectorRemote(odd).listWorkspaceFiles(gitlabRef))
			.rejects
			.toThrow(/unexpected payload/);

		const generic: GitlabConnectorService = {
			ListTree: vi.fn(async() => {
				throw new Error('connector timed out');
			}),
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		await expect(createGitlabConnectorRemote(generic).listWorkspaceFiles(gitlabRef))
			.rejects
			.toThrow(/connector timed out/);

		const unreadable: GitlabConnectorService = {
			ListTree: vi.fn(),
			GetFile: vi.fn(async() => ({ encoding: 'text', content: 'nope' })),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		await expect(createGitlabConnectorRemote(unreadable).readFile(gitlabRef, 'workspace/docs/a.md'))
			.rejects
			.toThrow(/not a readable text blob/);
	});

	it('uses CreateCommit when present and omits writeCommit otherwise', async() => {
		const withoutCommit: GitlabConnectorService = {
			ListTree: vi.fn(),
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
		};
		expect(createGitlabConnectorRemote(withoutCommit).writeCommit).toBeUndefined();

		const CreateCommit = vi.fn(async(_projectId: string, body: { commit_message: string }) => {
			expect(body.commit_message).toBe('Update 2 files from Typst Doc Studio');
			return { data: { id: 'commit-new' } };
		});
		const withCommit: GitlabConnectorService = {
			ListTree: vi.fn(),
			GetFile: vi.fn(),
			PutFile: vi.fn(),
			PostFile: vi.fn(),
			CreateCommit,
		};
		const result = await createGitlabConnectorRemote(withCommit).writeCommit!(gitlabRef, {
			branch: 'main',
			message: 'Update 2 files from Typst Doc Studio',
			files: [
				{ path: 'workspace/docs/a.md', content: '# Hello', sha: 'old' },
				{ path: 'workspace/typst/rules.typ', content: '#set page' },
			],
		});
		expect(CreateCommit).toHaveBeenCalledTimes(1);
		expect(result.commitSha).toBe('commit-new');
		expect(result.files.every((file) => file.sha === 'commit-new')).toBe(true);
	});
});
