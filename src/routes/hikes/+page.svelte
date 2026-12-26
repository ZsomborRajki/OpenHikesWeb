<script lang="ts">
	import { goto, afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { readTrailAddress } from '#lib/trails/trail-address.ts';
	import { MAP_FOCUS_ID } from '#lib/map/map-surface.ts';
	import { useApp } from '#lib/app/app-context.ts';
	import { libraryMap } from '#lib/library/library-map.ts';
	import LibraryScreen from '#lib/library/LibraryScreen.svelte';
	import { rememberRow, rememberList, useReturn } from '../trails/list-return.ts';
	import ListHeader from '../ListHeader.svelte';
	const { actions, scene } = useApp();
	const memory = useReturn();
	const list = memory.library;
	const launcher = memory.launcher;
	const restoreRow = memory.restoreRow;
	rememberList(true, (target, url) => {
		const route = url.pathname === resolve('/trails') && readTrailAddress(url.hash) !== null;
		memory.launcher = route ? MAP_FOCUS_ID : target;
		memory.restoreMap = rememberRow(MAP_FOCUS_ID);
		memory.restoreRow = rememberRow(memory.launcher);
	});
	afterNavigate(() => {
		if (!launcher || memory.launcher !== launcher) return;
		delete memory.launcher;
		delete memory.restoreRow;
		if (actions.removed) return;
		if (!restoreRow) document.getElementById(launcher)?.focus();
		else if (!list.rows.length || !list.ready) restoreRow(true);
	});
	$effect(() => list.watch());
	function open(address: string) {
		void goto(resolve('/hikes/[address]', { address }), {
			state: { fromLibrary: true, fromMap: true },
			persistState: true
		});
	}
	$effect(() => scene.show({ ...libraryMap(list.rows, open), view: list }));
</script>

<LibraryScreen
	{list}
	{actions}
	{restoreRow}
	href={(address) => resolve('/hikes/[address]', { address })}
>
	{#snippet header(search)}<ListHeader personal>{@render search()}</ListHeader>{/snippet}
</LibraryScreen>
