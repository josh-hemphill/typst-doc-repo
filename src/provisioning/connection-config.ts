/**
 * Reads the miniature maker config used by `pnpm provision`.
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PublisherConfig {
	uniqueName: string;
	friendlyName: string;
	prefix: string;
	optionValuePrefix: number;
}

export interface SolutionConfig {
	uniqueName: string;
	friendlyName: string;
	version: string;
}

export interface GitlabInstanceConfig {
	name: string;
	origin: string;
	host?: string;
	connectionName?: string;
}

export interface ConnectionConfig {
	publisher: PublisherConfig;
	solution: SolutionConfig;
	dataverse: {
		logicalNamePrefix: string;
	};
	gitlabInstances: GitlabInstanceConfig[];
}

export const DEFAULT_CONNECTION_CONFIG: ConnectionConfig = {
	publisher: {
		uniqueName: 'typstdocstudio',
		friendlyName: 'Typst Doc Studio',
		prefix: 'tds',
		optionValuePrefix: 72_710,
	},
	solution: {
		uniqueName: 'TypstDocStudio',
		friendlyName: 'Typst Doc Studio',
		version: '1.0.0.0',
	},
	dataverse: {
		logicalNamePrefix: 'tds',
	},
	gitlabInstances: [],
};

/**
 * Loads `deploy/connections.json`, then `connections.example.json`, then defaults.
 */
export async function loadConnectionConfig(
	repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..'),
): Promise<ConnectionConfig> {
	const explicit = join(repoRoot, 'deploy', 'connections.json');
	const example = join(repoRoot, 'deploy', 'connections.example.json');
	return mergeConnectionFile(explicit, example);
}

async function mergeConnectionFile(explicitPath: string, examplePath: string): Promise<ConnectionConfig> {
	const parsed = await readJsonIfPresent(explicitPath) ?? await readJsonIfPresent(examplePath);
	if (!parsed) {
		return DEFAULT_CONNECTION_CONFIG;
	}
	return {
		...DEFAULT_CONNECTION_CONFIG,
		...parsed,
		publisher: { ...DEFAULT_CONNECTION_CONFIG.publisher, ...parsed.publisher },
		solution: { ...DEFAULT_CONNECTION_CONFIG.solution, ...parsed.solution },
		dataverse: { ...DEFAULT_CONNECTION_CONFIG.dataverse, ...parsed.dataverse },
		gitlabInstances: parsed.gitlabInstances ?? DEFAULT_CONNECTION_CONFIG.gitlabInstances,
	};
}

async function readJsonIfPresent(path: string): Promise<Partial<ConnectionConfig> | undefined> {
	try {
		return JSON.parse(await readFile(path, 'utf8')) as Partial<ConnectionConfig>;
	}
	catch(error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
			return undefined;
		}
		throw error;
	}
}
