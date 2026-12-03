<!--
	The site's front page: what opens here, where to get the app that shares
	it, and the way to draw a trail of one's own.
-->
<script lang="ts">
	import Mountain from '@lucide/svelte/icons/mountain';
	import Route from '@lucide/svelte/icons/route';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import EmptyState from '#lib/design/EmptyState.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import { APP_STORE_URL } from './app-store.ts';

	/** Where a trail is made. */
	let { makeHref }: { makeHref: string } = $props();
</script>

<Screen>
	<ScreenHeader title="Shared Hikes" />
	<EmptyState icon={Mountain} title="Hikes From OpenHikes Open Here">
		Share a hike from the OpenHikes app, and its link shows the line on the map, the figures and the
		elevation to anyone you send it to.
	</EmptyState>
	<ActionRow>
		<ActionButton variant="prominent" icon={Smartphone} href={APP_STORE_URL}>
			Get OpenHikes
		</ActionButton>
		<ActionButton icon={Route} href={makeHref}>Make a Trail</ActionButton>
	</ActionRow>
	<p class="make">
		Or draw one here: click the map stop by stop, and download it as a GPX file to open with the
		app.
	</p>
</Screen>

<style>
	.make {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}
</style>
