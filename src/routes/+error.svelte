<!-- Any address with no screen behind it: never a link to a hike, which has its own states. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { useApp } from '#lib/app/app-context.ts';
	import PageNotFoundScreen from '#lib/hikes/PageNotFoundScreen.svelte';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';

	const { scene } = useApp();

	$effect(() => {
		scene.show(EMPTY_MAP_CONTENT);
	});
</script>

<PageNotFoundScreen homeHref={resolve('/')} />
