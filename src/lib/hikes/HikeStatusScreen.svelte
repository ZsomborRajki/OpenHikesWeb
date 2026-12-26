<!--
	What a link shows until its hike is on screen: that it is on its way, or
	why it will not come, and what to do about it.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useLanguage } from '#lib/general/language.svelte.ts';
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

	const language = useLanguage();
	const t = $derived(language.text);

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
		<ScreenHeader back={{ href: homeHref, label: t.trails }} title={t.openingHike} />
		<div role="status">
			<EmptyState icon={LoaderCircle} title={t.gettingHike}>
				{t.hikeSoon}
			</EmptyState>
		</div>
	{:else if status === 'notFound'}
		<ScreenHeader back={{ href: homeHref, label: t.trails }} title={t.hikeNotFound} />
		<EmptyState icon={MapPinOff} title={t.badHikeLink}>
			{t.badHikeLinkHint}
		</EmptyState>
		{@render children?.()}
	{:else if status === 'unreadable'}
		<ScreenHeader back={{ href: homeHref, label: t.trails }} title={t.hikeUnavailable} />
		<EmptyState icon={FileX} title={t.hikeUnreadable}>
			{t.hikeUnreadableHint}
		</EmptyState>
	{:else}
		<ScreenHeader back={{ href: homeHref, label: t.trails }} title={t.hikeNotLoaded} />
		<EmptyState icon={WifiOff} title={t.hikeLoadFailed}>
			{t.checkConnection}
		</EmptyState>
		<ActionButton icon={RefreshCw} onclick={onRetry}>{t.tryAgain}</ActionButton>
	{/if}
</Screen>
