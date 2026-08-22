import { createRouter, createWebHashHistory } from 'vue-router';

declare module 'vue-router' {
	interface RouteMeta {
		title?: string;
		subtitle?: string | null;
		hidePageHeading?: boolean;
	}
}

export const router = createRouter({
	history: createWebHashHistory(import.meta.env.BASE_URL),
	routes: [
		{
			path: '/',
			name: 'workspace',
			component: async() => import('@/views/WorkspaceView.vue'),
			meta: { hidePageHeading: true },
		},
		{
			path: '/:pathMatch(.*)*',
			name: 'not-found',
			component: async() => import('@/views/NotFoundView.vue'),
			meta: {
				title: 'Not found',
				subtitle: null,
			},
		},
	],
});
