<!--
	The site's front page: what opens here, where to get the app that shares
	it, the way to draw a trail of one's own, and the way to edit a GPX file.
-->
<script lang="ts">
	import FilePen from '@lucide/svelte/icons/file-pen';
	import Mountain from '@lucide/svelte/icons/mountain';
	import Route from '@lucide/svelte/icons/route';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import EmptyState from '#lib/design/EmptyState.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import { APP_STORE_URL } from './app-store.ts';

	interface Props {
		find: import('svelte').Snippet;
		previewing: boolean;
		/** Where a trail is made. */
		makeHref: string;
		trailsHref: string;
		libraryHref: string;
		/** Where a GPX file is edited. */
		editHref: string;
	}

	let { find, previewing, libraryHref, trailsHref, makeHref, editHref }: Props = $props();
</script>

<Screen>
	<ScreenHeader title="Shared Hikes" />
	{@render find()}
	{#if !previewing}
		<ActionButton variant="prominent" icon={Route} href={trailsHref}>Browse Trails</ActionButton>
		<ActionButton href={libraryHref}>My Hikes</ActionButton>
		<EmptyState icon={Mountain} title="Hikes From OpenHikes Open Here">
			Share a hike from the OpenHikes app, and its link shows the line on the map, the figures and
			the elevation to anyone you send it to.
		</EmptyState>
		<ActionRow>
			<ActionButton icon={Smartphone} href={APP_STORE_URL}>Get OpenHikes</ActionButton>
			<ActionButton icon={Route} href={makeHref}>Make a Trail</ActionButton>
			<ActionButton icon={FilePen} href={editHref}>Edit a GPX File</ActionButton>
		</ActionRow>
		<p class="make">
			Or draw one here: click the map stop by stop, and download it as a GPX file to open with the
			app. A GPX file of your own can be cut, reshaped and downloaded again too.
		</p>
	{/if}
</Screen>

<style>
	.make {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}
</style>
