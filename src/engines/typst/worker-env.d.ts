/// <reference lib="webworker" />

interface ImportMeta {
	glob: (
		pattern: string | string[],
		options?: {
			query?: string;
			import?: string;
			eager?: boolean;
		},
	) => Record<string, string>;
}
