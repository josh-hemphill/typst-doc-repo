<script setup lang="ts">
import { useRouter } from 'vue-router';

const router = useRouter();
</script>

<template>
	<v-container class="py-12">
		<v-card
			class="pa-6 mx-auto"
			max-width="560"
		>
			<h1 class="text-h5 mb-2">
				Page not found
			</h1>
			<p class="text-body-1 mb-4">
				That path is not part of Typst Doc Studio.
			</p>
			<v-btn
				color="primary"
				variant="flat"
				@click="router.push({ name: 'workspace' })"
			>
				Back to workspace
			</v-btn>
		</v-card>
	</v-container>
</template>
