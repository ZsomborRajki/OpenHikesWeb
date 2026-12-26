<script lang="ts">
	import PersonalPage from './PersonalPage.svelte';
	import type { PageProps } from './$types';
	let { params }: PageProps = $props();
</script>

{#key params.address}<PersonalPage address={params.address} />{/key}
