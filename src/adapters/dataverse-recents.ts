import type { WorkspaceRecentRecord } from '@/domain/workspace-recent.ts';
import {
	DEFAULT_DATAVERSE_PREFIX,
	DEFAULT_OPTION_VALUE_PREFIX,
	recentFieldsFromSource,
	workspaceProviderChoiceValue,
	workspaceProviderFromChoiceValue,
	workspaceRecentFromSource,
	workspaceSourceFromRecentFields,
} from '@/domain/workspace-recent.ts';

export interface WorkspaceRecentsPort {
	list: () => Promise<WorkspaceRecentRecord[]>;
	upsert: (record: WorkspaceRecentRecord) => Promise<WorkspaceRecentRecord>;
}

export interface DataverseRecentRow {
	[column: string]: string | number | undefined;
}

export interface DataverseRecentsClient {
	getAll: () => Promise<{ data: DataverseRecentRow[] }>;
	create: (row: DataverseRecentRow) => Promise<{ data: DataverseRecentRow }>;
	update: (id: string, row: DataverseRecentRow) => Promise<void>;
}

export interface DataverseRecentsOptions {
	prefix?: string;
	optionValuePrefix?: number;
}

/**
 * No-op recents store used in standalone Vite/Pages.
 */
export function createNoopRecentsPort(): WorkspaceRecentsPort {
	return {
		async list() {
			return [];
		},
		async upsert(record) {
			return record;
		},
	};
}

/**
 * In-memory recents store for tests.
 */
export function createMemoryRecentsPort(seed: WorkspaceRecentRecord[] = []): WorkspaceRecentsPort {
	let rows = [...seed];
	return {
		async list() {
			return [...rows].sort((left, right) => right.lastOpenedAt - left.lastOpenedAt);
		},
		async upsert(record) {
			const key = recentFieldsFromSource(record.source).sourceKey;
			const existing = rows.find((row) => recentFieldsFromSource(row.source).sourceKey === key);
			const next = { ...record, id: record.id ?? existing?.id ?? key };
			rows = [next, ...rows.filter((row) => recentFieldsFromSource(row.source).sourceKey !== key)];
			return next;
		},
	};
}

/**
 * Returns whether a PAC-generated (or fake) client exposes Dataverse CRUD.
 */
export function isDataverseRecentsClient(value: unknown): value is DataverseRecentsClient {
	if (!value || typeof value !== 'object') {
		return false;
	}
	const client = value as DataverseRecentsClient;
	return typeof client.getAll === 'function'
		&& typeof client.create === 'function'
		&& typeof client.update === 'function';
}

/**
 * Picks Dataverse when hosted with a generated client; otherwise a no-op port.
 */
export function createWorkspaceRecentsPort(input: {
	hosted: boolean;
	client?: unknown;
	prefix?: string;
	optionValuePrefix?: number;
}): WorkspaceRecentsPort {
	if (!input.hosted || !isDataverseRecentsClient(input.client)) {
		return createNoopRecentsPort();
	}
	return createDataverseRecentsPort(input.client, {
		prefix: input.prefix,
		optionValuePrefix: input.optionValuePrefix,
	});
}

/**
 * Dataverse recents store over a PAC-generated (or fake) client.
 */
export function createDataverseRecentsPort(
	client: DataverseRecentsClient,
	options: DataverseRecentsOptions = {},
): WorkspaceRecentsPort {
	const prefix = (options.prefix ?? DEFAULT_DATAVERSE_PREFIX).toLowerCase();
	const optionValuePrefix = options.optionValuePrefix ?? DEFAULT_OPTION_VALUE_PREFIX;
	const idColumn = `${prefix}_workspacerecentid`;

	return {
		async list() {
			const response = await client.getAll();
			const records: WorkspaceRecentRecord[] = [];
			for (const row of response.data) {
				const parsed = rowToRecent(row, prefix, optionValuePrefix);
				if (parsed) {
					records.push(parsed);
				}
			}
			return records.sort((left, right) => right.lastOpenedAt - left.lastOpenedAt);
		},
		async upsert(record) {
			const fields = recentFieldsFromSource(record.source);
			const listed = await client.getAll();
			const existing = listed.data.find((row) => row[`${prefix}_sourcekey`] === fields.sourceKey);
			const row = recentToRow(record, prefix, optionValuePrefix);
			const existingId = existing?.[idColumn];
			if (typeof existingId === 'string' && existingId.length > 0) {
				await client.update(existingId, row);
				return { ...record, id: existingId };
			}
			const created = await client.create(row);
			const createdId = created.data[idColumn];
			return {
				...record,
				id: typeof createdId === 'string' ? createdId : record.id,
			};
		},
	};
}

/**
 * Maps a recent record onto prefixed Dataverse columns.
 */
export function recentToRow(
	record: WorkspaceRecentRecord,
	prefix = DEFAULT_DATAVERSE_PREFIX,
	optionValuePrefix = DEFAULT_OPTION_VALUE_PREFIX,
): DataverseRecentRow {
	const p = prefix.toLowerCase();
	const fields = recentFieldsFromSource(record.source);
	return {
		[`${p}_name`]: record.title,
		[`${p}_sourcekey`]: fields.sourceKey,
		[`${p}_provider`]: workspaceProviderChoiceValue(fields.provider, optionValuePrefix),
		[`${p}_origin`]: fields.origin,
		[`${p}_projectpath`]: fields.projectPath,
		[`${p}_branch`]: fields.branch,
		[`${p}_rootpath`]: fields.rootPath,
		[`${p}_lastfilepath`]: record.lastFilePath ?? '',
		[`${p}_lastopenedon`]: new Date(record.lastOpenedAt).toISOString(),
	};
}

/**
 * Parses a prefixed Dataverse row into a recent record.
 */
export function rowToRecent(
	row: DataverseRecentRow,
	prefix = DEFAULT_DATAVERSE_PREFIX,
	optionValuePrefix = DEFAULT_OPTION_VALUE_PREFIX,
): WorkspaceRecentRecord | null {
	const p = prefix.toLowerCase();
	const providerValue = row[`${p}_provider`];
	const provider = typeof providerValue === 'number'
		? workspaceProviderFromChoiceValue(providerValue, optionValuePrefix)
		: null;
	if (!provider) {
		return null;
	}
	const source = workspaceSourceFromRecentFields({
		provider,
		origin: stringField(row[`${p}_origin`]),
		projectPath: stringField(row[`${p}_projectpath`]),
		branch: stringField(row[`${p}_branch`]),
		rootPath: stringField(row[`${p}_rootpath`]),
	});
	if (!source) {
		return null;
	}
	const openedRaw = stringField(row[`${p}_lastopenedon`]);
	const openedAt = Date.parse(openedRaw);
	const id = stringField(row[`${p}_workspacerecentid`]);
	return workspaceRecentFromSource({
		id: id.length > 0 ? id : undefined,
		source,
		title: stringField(row[`${p}_name`]),
		lastFilePath: stringField(row[`${p}_lastfilepath`]),
		lastOpenedAt: Number.isFinite(openedAt) ? openedAt : 0,
	});
}

function stringField(value: string | number | undefined): string {
	return typeof value === 'string' ? value : '';
}
