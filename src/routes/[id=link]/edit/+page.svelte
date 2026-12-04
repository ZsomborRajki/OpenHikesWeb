<!--
	Edit Route on a shared hike, an editor for each link. SvelteKit keeps a
	page on screen when only its parameters change, as a link to another
	hike's editor does, and an editor reads its link and its address once,
	as it opens: so another link closes this editor and opens one of its own.
-->
<script lang="ts">
	import HikeEdit from './HikeEdit.svelte';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
</script>

{#key params.id}
	<HikeEdit id={params.id} />
{/key}
