<script lang="ts">
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { goto, afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { readTrailAddress } from '#lib/trails/trail-address.ts';
	import { MAP_FOCUS_ID } from '#lib/map/map-surface.ts';
	import { useApp } from '#lib/app/app-context.ts';
	import { libraryMap } from '#lib/library/library-map.ts';
	import LibraryScreen from '#lib/library/LibraryScreen.svelte';
	import { rememberRow, rememberList, useEntry, useReturn } from '../trails/list-return.ts';
	import ListHeader from '../ListHeader.svelte';
	const { actions, scene, importer, backups } = useApp();
	const memory = useReturn();
	const list = memory.library;
	const entry = useEntry();
	const prior = entry.personal;
	let ready = $state(false);
	rememberList(true, (target, url) => {
		const route = url.pathname === resolve('/trails') && readTrailAddress(url.hash) !== null;
		const launcher = route ? MAP_FOCUS_ID : target;
		entry.personal = {
			launcher,
			restoreRow: rememberRow(launcher),
			restoreMap: rememberRow(MAP_FOCUS_ID)
		};
		memory.personal = entry.personal;
	});
	afterNavigate(({ from }) => {
		if (from?.url.pathname === resolve('/hikes')) return;
		if (!prior || actions.removed) return;
		// The map regains its tabindex when the list scene reaches the surface.
		void tick().then(() => {
			if (prior.launcher === MAP_FOCUS_ID && prior.restoreRow(false)) return;
			if (!list.rows.length || !list.ready) prior.restoreRow(true);
			else ready = true;
		});
	});
	function open(address: string) {
		void goto(resolve('/hikes/[address]', { address }), {
			state: { fromLibrary: true, fromMap: true, listEntry: page.state.listEntry ?? 0 },
			persistState: true
		});
	}
	$effect(() => scene.show({ ...libraryMap(list.rows, open), view: list, visit: entry }));
</script>

<LibraryScreen
	{list}
	{actions}
	{importer}
	{backups}
	totals={resolve('/hikes') + '?view=totals'}
	history={resolve('/hikes') + '?view=history'}
	restoreRow={ready ? prior?.restoreRow : undefined}
	href={(address) => resolve('/hikes/[address]', { address })}
>
	{#snippet header(search)}<ListHeader personal>{@render search()}</ListHeader>{/snippet}
</LibraryScreen>
