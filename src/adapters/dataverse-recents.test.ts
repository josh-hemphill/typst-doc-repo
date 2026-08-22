import type { DataverseRecentRow } from './dataverse-recents.ts';
import { describe, expect, it } from 'vitest';
import { workspaceRecentFromSource } from '@/domain/workspace-recent.ts';
import {
	createDataverseRecentsPort,
	createMemoryRecentsPort,
	createWorkspaceRecentsPort,
	recentToRow,
	rowToRecent,
} from './dataverse-recents.ts';

const gitlabRecord = workspaceRecentFromSource({
	source: {
		kind: 'gitlab',
		gitlab: {
			origin: 'https://gitlab.example.com',
			projectPath: 'pub/handbook',
			ref: 'main',
			rootPath: 'workspace',
		},
	},
	title: 'Handbook',
	lastFilePath: 'docs/a.md',
	lastOpenedAt: 1_700_000_000_000,
});

describe('dataverse recents port', () => {
	it('round-trips a row with the publisher prefix', () => {
		const row = recentToRow(gitlabRecord, 'tds');
		expect(row.tds_sourcekey).toBe('gitlab:gitlab.example.com/pub/handbook@main:workspace');
		expect(rowToRecent(row, 'tds')?.title).toBe('Handbook');
	});

	it('upserts by sourcekey then updates the existing row', async() => {
		const rows: Array<Record<string, string | number | undefined>> = [];
		const port = createDataverseRecentsPort({
			async getAll() {
				return { data: rows };
			},
			async create(row: DataverseRecentRow) {
				const stored = { ...row, tds_workspacerecentid: 'row-1' };
				rows.push(stored);
				return { data: stored };
			},
			async update(id, row) {
				const index = rows.findIndex((item) => item.tds_workspacerecentid === id);
				if (index >= 0) {
					rows[index] = { ...rows[index], ...row };
				}
			},
		});
		const created = await port.upsert(gitlabRecord);
		expect(created.id).toBe('row-1');
		await port.upsert({ ...gitlabRecord, title: 'Handbook v2' });
		expect(rows).toHaveLength(1);
		expect(rows[0]?.tds_name).toBe('Handbook v2');
		const listed = await port.list();
		expect(listed[0]?.title).toBe('Handbook v2');
	});

	it('keeps an in-memory port sorted by last opened', async() => {
		const port = createMemoryRecentsPort();
		await port.upsert({ ...gitlabRecord, lastOpenedAt: 1, title: 'Older' });
		await port.upsert({
			...gitlabRecord,
			source: {
				kind: 'github',
				github: { owner: 'acme', repo: 'other', ref: 'main', rootPath: '' },
			},
			title: 'Newer',
			lastOpenedAt: 2,
		});
		const listed = await port.list();
		expect(listed.map((item) => item.title)).toEqual(['Newer', 'Older']);
	});

	it('uses a no-op port until a generated Dataverse client exists', async() => {
		const missing = createWorkspaceRecentsPort({ hosted: true, client: null });
		expect(await missing.list()).toEqual([]);
		expect(await missing.upsert(gitlabRecord)).toEqual(gitlabRecord);
		const standalone = createWorkspaceRecentsPort({ hosted: false, client: {
			async getAll() {
				return { data: [recentToRow(gitlabRecord)] };
			},
			async create(row: DataverseRecentRow) {
				return { data: row };
			},
			async update() {},
		} });
		expect(await standalone.list()).toEqual([]);
		expect(rowToRecent({ tds_provider: 'gitlab' }, 'tds')).toBeNull();
		const hosted = createWorkspaceRecentsPort({
			hosted: true,
			client: {
				async getAll() {
					return { data: [{ ...recentToRow(gitlabRecord), tds_workspacerecentid: 'row-1' }] };
				},
				async create(row: DataverseRecentRow) {
					return { data: row };
				},
				async update() {},
			},
		});
		const listed = await hosted.list();
		expect(listed[0]?.title).toBe('Handbook');
	});
});
