<script lang="ts">
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { outings, nextChange } from '#lib/library/activity/totals.ts';
	import ActivityScreen from '#lib/library/activity/ActivityScreen.svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { useApp } from '#lib/app/app-context.ts';
	import { libraryMap } from '#lib/library/library-map.ts';
	import { LibraryList } from '#lib/library/library-list.svelte.ts';
	import LibraryScreen from '#lib/library/LibraryScreen.svelte';
	const { library, actions, scene, importer, backups } = useApp();
	const units = useUnits();
	const list = new LibraryList(library);
	const view = $derived(page.url.searchParams.get('view'));
	const activity = $derived(view === 'totals' || view === 'history' ? view : null);
	let now = $state.raw(new Date());
	$effect(() => {
		if (activity && list.rows.length) now = new Date();
	});
	$effect(() => {
		if (!activity || !list.rows.length) return;
		const timer = setTimeout(() => (now = new Date()), nextChange(list.rows, now, units.locale));
		return () => clearTimeout(timer);
	});
	const entries = $derived(activity ? outings(list.rows, now.getTime()) : []);
	const visible = $derived.by(() => {
		if (!activity) return list.rows;
		const ids = new Set(entries.map((e) => e.id));
		return list.rows.filter((row) => ids.has(row.id));
	});
	function href(address: string, record?: string) {
		const base = resolve('/hikes/[address]', { address });
		return activity ? base + '?from=' + activity + (record ? '&record=' + record : '') : base;
	}
	let restore = $state('');
	afterNavigate(({ from }) => {
		const prior = from?.url.searchParams;
		const origin = prior?.get('view');
		if (!activity && (origin === 'totals' || origin === 'history')) restore = 'open-' + origin;
		else if (activity && prior?.get('from') === activity) {
			restore =
				activity === 'history'
					? 'walk-' + String(from?.params?.address)
					: 'record-' + String(prior.get('record'));
		}
	});
	$effect(() => {
		if (!list.ready || !restore) return;
		const target = restore;
		restore = '';
		void tick().then(() =>
			(
				document.getElementById(target) ?? document.getElementById('activity')?.querySelector('a')
			)?.focus()
		);
	});
	$effect(() => {
		if (!importer.busy && !backups.busy) return list.watch();
	});
	$effect(() => {
		scene.show(
			libraryMap(visible, (address) => {
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- href appends the return screen to the resolved address
				void goto(href(address));
			})
		);
	});
</script>

<svelte:window onfocus={() => (now = new Date())} />
{#if activity}
	<ActivityScreen
		{list}
		{now}
		{entries}
		{href}
		view={activity}
		back={resolve('/hikes')}
		edit={resolve('/edit')}
	/>
{:else}
	<LibraryScreen
		totals={resolve('/hikes') + '?view=totals'}
		history={resolve('/hikes') + '?view=history'}
		{list}
		{actions}
		{importer}
		{backups}
		home={resolve('/')}
		edit={resolve('/edit')}
		trails={resolve('/trails')}
		make={resolve('/make')}
		{href}
	/>
{/if}
