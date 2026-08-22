import { describe, expect, it, vi } from 'vitest';
import {
	bindingsFromGenerated,
	findGitlabConnectorBinding,
	resolveGitlabConnectorBindings,
} from '@/config/gitlab-connector-bindings.ts';
import { GITHUB_HOSTED_MESSAGE, connectorMissingMessage } from '@/domain/studio-error.ts';
import { createGithubWorkspaceRemote, createGitlabWorkspaceRemote } from './remote-factory.ts';
import type { GitlabConnectorService } from './gitlab-connector.ts';

function fakeClient(): GitlabConnectorService {
	return {
		ListTree: vi.fn(async() => []),
		GetFile: vi.fn(),
		PutFile: vi.fn(),
		PostFile: vi.fn(),
	};
}

describe('gitlab connector bindings', () => {
	it('binds one generated client to the env host and matches by origin hostname', () => {
		const client = fakeClient();
		expect(bindingsFromGenerated(null, 'gitlab.example.com')).toEqual([]);
		expect(bindingsFromGenerated(client, '')).toEqual([]);
		expect(bindingsFromGenerated(client, 'https://GitLab.Example.com/api/v4')).toEqual([
			{ originHost: 'gitlab.example.com', client },
		]);
		const bindings = bindingsFromGenerated(client, 'gitlab.example.com');
		expect(findGitlabConnectorBinding(bindings, 'https://gitlab.example.com')).toEqual(bindings[0]);
		expect(findGitlabConnectorBinding(bindings, 'https://gitlab.com')).toBeUndefined();
		expect(resolveGitlabConnectorBindings()).toEqual([]);
	});
});

describe('remote factory', () => {
	it('uses the connector for a bound hosted origin and fetch when standalone', async() => {
		const client = fakeClient();
		const hosted = createGitlabWorkspaceRemote('https://gitlab.example.com', {
			hosted: true,
			bindings: [{ originHost: 'gitlab.example.com', client }],
		});
		await hosted.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'pub/handbook',
			ref: 'main',
			rootPath: '',
		});
		expect(client.ListTree).toHaveBeenCalledWith('pub/handbook', 'main', undefined, true, 100, 1);

		const fetchImpl = vi.fn(async() => new Response(JSON.stringify([]), { status: 200 }));
		const standalone = createGitlabWorkspaceRemote('https://gitlab.example.com', {
			hosted: false,
			token: 'glpat-x',
			fetchImpl: fetchImpl as unknown as typeof fetch,
		});
		await standalone.listWorkspaceFiles({
			origin: 'https://gitlab.example.com',
			projectPath: 'pub/handbook',
			ref: 'main',
			rootPath: '',
		});
		expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('/api/v4/projects/pub%2Fhandbook/repository/tree');
	});

	it('throws connector-missing and hosted-GitHub errors before touching fetch', () => {
		expect(() => createGitlabWorkspaceRemote('https://gitlab.example.com', {
			hosted: true,
			bindings: [],
		})).toThrow(connectorMissingMessage('gitlab.example.com'));

		expect(() => createGithubWorkspaceRemote({ hosted: true })).toThrow(GITHUB_HOSTED_MESSAGE);

		const fetchImpl = vi.fn(async() => new Response(JSON.stringify({
			sha: '1',
			content: '',
			encoding: 'base64',
		}), { status: 200 }));
		const github = createGithubWorkspaceRemote({
			hosted: false,
			fetchImpl: fetchImpl as unknown as typeof fetch,
		});
		expect(github).toBeTruthy();
	});
});
