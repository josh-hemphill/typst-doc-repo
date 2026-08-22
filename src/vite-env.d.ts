/// <reference types="vite/client" />

declare module '*.wasm?url' {
	const src: string;
	export default src;
}

interface ImportMetaEnv {
	readonly DEV: boolean;
	readonly MODE: string;
	readonly PROD: boolean;
	readonly SSR: boolean;
	readonly VITE_GITHUB_API_BASE_URL?: string;
	readonly VITE_GITLAB_API_BASE_URL?: string;
	readonly VITE_POWER_APPS_HOST?: string;
	readonly VITE_DATAVERSE_PREFIX?: string;
	readonly VITE_DATAVERSE_OPTION_VALUE_PREFIX?: string;
	readonly VITE_GITLAB_CONNECTOR_HOST?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
