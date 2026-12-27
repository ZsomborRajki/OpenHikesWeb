<script lang="ts">
	import { useApp } from '#lib/app/app-context.ts';
	import Trails from './Trails.svelte';

	const app = useApp();
</script>

{#key !!app.publications}
	<Trails />
{/key}
