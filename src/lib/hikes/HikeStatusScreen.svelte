<!--
	What a link shows until its hike is on screen: that it is on its way, or
	why it will not come, and what to do about it.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import FileX from '@lucide/svelte/icons/file-x';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import MapPinOff from '@lucide/svelte/icons/map-pin-off';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import WifiOff from '@lucide/svelte/icons/wifi-off';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import EmptyState from '#lib/design/EmptyState.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import type { LoadProblem } from './shared-hike-source.ts';

	interface Props {
		children?: Snippet;
		homeHref: string;
		status: 'loading' | LoadProblem;
		/** Asks for the hike again, after it could not be had. */
		onRetry: () => void;
	}

	let { homeHref, status, onRetry, children }: Props = $props();
</script>

<Screen>
	{#if status === 'loading'}
		<ScreenHeader back={{ href: homeHref, label: 'Trails' }} title="Opening Hike" />
		<div role="status">
			<EmptyState icon={LoaderCircle} title="Getting the Hike">
				It will appear here in a moment.
			</EmptyState>
		</div>
	{:else if status === 'notFound'}
		<ScreenHeader back={{ href: homeHref, label: 'Trails' }} title="Hike Not Found" />
		<EmptyState icon={MapPinOff} title="This Link Doesn’t Open a Hike">
			The person who shared it may have stopped sharing it, or the link may be cut short. Ask them
			to share it again.
		</EmptyState>
		{@render children?.()}
	{:else if status === 'unreadable'}
		<ScreenHeader back={{ href: homeHref, label: 'Trails' }} title="Hike Can’t Be Shown" />
		<EmptyState icon={FileX} title="This Hike Can’t Be Read Here">
			It was shared in a form this page doesn’t know. Ask the person who shared it to share it again
			from the latest OpenHikes.
		</EmptyState>
	{:else}
		<ScreenHeader back={{ href: homeHref, label: 'Trails' }} title="Hike Not Loaded" />
		<EmptyState icon={WifiOff} title="The Hike Couldn’t Be Loaded">
			Check the connection, then try again.
		</EmptyState>
		<ActionButton icon={RefreshCw} onclick={onRetry}>Try Again</ActionButton>
	{/if}
</Screen>
