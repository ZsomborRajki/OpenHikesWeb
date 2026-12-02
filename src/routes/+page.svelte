<!-- The front page: what opens at openhikes.app, over a map of the Alps. -->
<script lang="ts">
	import { useApp } from '#lib/app/app-context.ts';
	import WelcomeScreen from '#lib/hikes/WelcomeScreen.svelte';
	import { OPENING_BOUNDS } from '#lib/map/framing.ts';

	const { scene } = useApp();

	$effect(() => {
		scene.show({ lines: [], markers: [], frame: OPENING_BOUNDS });
	});
</script>

<WelcomeScreen />
