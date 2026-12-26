<!--
	The root: builds the app once and draws its one window. Every route below
	is a screen in the panel.
-->
<script lang="ts">
	import '#lib/design/tokens.css';
	import '#lib/design/base.css';
	import { version } from '$app/env';
	import { onMount } from 'svelte';
	onMount(() => {
		if (!('serviceWorker' in navigator)) return;
		const announce = () =>
			navigator.serviceWorker.controller?.postMessage('openhikes-shell-' + version);
		announce();
		navigator.serviceWorker.addEventListener('controllerchange', announce);
		return () => navigator.serviceWorker.removeEventListener('controllerchange', announce);
	});
	import { MAP_ENGINE } from '$app/env/public';
	import { goto, afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { readList } from '#lib/trails/list-link.ts';
	import { LibraryList } from '#lib/library/library-list.svelte.ts';
	import { provideReturn } from './trails/list-return.ts';
	import { trailFragment, type TrailAddress } from '#lib/trails/trail-address.ts';
	import HikingRoutes from '#lib/trails/HikingRoutes.svelte';
	import { page } from '$app/state';
	import { provideApp } from '#lib/app/app-context.ts';
	import { composeApp } from '#lib/app/composition.ts';
	import favicon from '#lib/assets/favicon.svg';
	import { provideUnits, UnitSettings } from '#lib/general/unit-settings.svelte.ts';
	import AppShell from '#lib/shell/AppShell.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const app = composeApp({ mapEngine: MAP_ENGINE, language: navigator.language });
	provideApp(app);
	provideReturn(new LibraryList(app.library));
	provideUnits(new UnitSettings(navigator.language));
	afterNavigate(() => app.scene.showRoutes());
	function open(address: TrailAddress) {
		const fragment = trailFragment(address);
		const front = page.url.pathname === resolve('/');
		const shallow = front || page.url.pathname === resolve('/trails');
		const current = (page.shallow?.url ?? page.url).hash;
		const fromLibrary = page.url.pathname === resolve('/hikes');
		const fromList = fromLibrary || (shallow && !!readList(current));
		app.scene.showRoutes();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append the selected relation to the resolved trail page
		void goto((front ? resolve('/') : resolve('/trails')) + fragment, {
			shallow,
			persistState: fromList,
			state: fromList ? { fromLibrary, trailId: address.relationId, fromMap: true } : {}
		});
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<AppShell
	locate={app.locate}
	scene={app.scene}
	createMapSurface={app.createMapSurface}
	screenKey={page.url.pathname}
>
	{@render children()}
</AppShell>
{#if app.scene.routeSheet}
	<HikingRoutes
		scene={app.scene}
		sheet={app.scene.routeSheet}
		inspect={app.inspectRoute}
		{open}
		close={() => app.scene.showRoutes()}
	/>
{/if}
