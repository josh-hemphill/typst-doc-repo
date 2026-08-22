/**
 * Adopter-facing brand and feature flags for Typst Doc Studio.
 */
export interface AppBrand {
	name: string;
	tagline: string;
}

export interface AppConfig {
	brand: AppBrand;
	features: {
		showSetupBanner: boolean;
	};
}

export const appConfig: AppConfig = {
	brand: {
		name: 'Typst Doc Studio',
		tagline: 'Markdown + visual Typst rules → publishable documents',
	},
	features: {
		showSetupBanner: true,
	},
};
