<!-- The site's front page: what opens here, and where to get the app that shares it. -->
<script lang="ts">
	import Mountain from '@lucide/svelte/icons/mountain';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import EmptyState from '#lib/design/EmptyState.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import { APP_STORE_URL } from './app-store.ts';
</script>

<Screen>
	<ScreenHeader title="Shared Hikes" />
	<EmptyState icon={Mountain} title="Hikes From OpenHikes Open Here">
		Share a hike from the OpenHikes app, and its link shows the line on the map, the figures and the
		elevation to anyone you send it to.
	</EmptyState>
	<ActionButton variant="prominent" icon={Smartphone} href={APP_STORE_URL}
		>Get OpenHikes</ActionButton
	>
</Screen>
