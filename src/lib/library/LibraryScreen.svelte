<script lang="ts">
	import { words, matchesWords } from '#lib/general/name-words.ts';
	import { SvelteMap } from 'svelte/reactivity';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import { ordered, type Order } from './hike-order.ts';
	import type { LibraryList } from './library-list.svelte.ts';
	import type { LibraryActions } from './library-actions.svelte.ts';
	import LibraryRows from './LibraryRows.svelte';
	import LibraryProblem from './LibraryProblem.svelte';
	import LibraryFeedback from './LibraryFeedback.svelte';
	import LibraryTransfers from './LibraryTransfers.svelte';
	import type { ImportGpx } from './import-gpx.svelte.ts';
	import type { Backups } from './backup/backups.svelte.ts';
	interface Props {
		importer: ImportGpx;
		backups: Backups;
		list: LibraryList;
		actions: LibraryActions;
		home: string;
		totals: string;
		history: string;
		edit: string;
		trails: string;
		make: string;
		href: (address: string) => string;
	}
	let passphrase = $state('');
	let { list, actions, importer, backups, totals, history, home, edit, trails, make, href }: Props =
		$props();
	let order = $state<Order>('newest');
	let query = $state('');
	const rows = $derived.by(() => {
		const parts = words(query);
		const visible = query.trim()
			? list.rows.filter((row) =>
					matchesWords(parts, [row.title, row.notes ?? '', ...row.placeNames])
				)
			: list.rows;
		return ordered(visible, order);
	});
	const selected = new SvelteMap<string, string>();
	const picks = $derived(rows.filter((row) => selected.get(row.address) === row.revision));
	const stale = $derived(picks.length !== selected.size);
	function toggle(address: string, revision: string) {
		if (selected.get(address) === revision) selected.delete(address);
		else selected.set(address, revision);
	}
	async function remove() {
		if (await actions.remove(picks)) selected.clear();
	}
</script>

<Screen>
	<ScreenHeader title="My Hikes" back={{ label: 'Home', href: home }} />
	<ActionRow>
		<ActionButton id="open-totals" href={totals}>Totals</ActionButton>
		<ActionButton id="open-history" href={history}>History</ActionButton>
	</ActionRow>
	<LibraryFeedback {actions} />
	<p class="hint">Saved only in this browser. It can remove hikes even with persistent storage.</p>
	<LibraryTransfers
		{importer}
		bind:passphrase
		{backups}
		count={list.rows.length}
		blocked={!list.ready || !!list.problem || actions.busy}
	/>
	{#if list.problem}
		<LibraryProblem problem={list.problem} />
		<ActionButton onclick={() => void list.refresh()}>Try Again</ActionButton>
	{/if}
	{#if !list.ready}
		<p role="status">Opening My Hikes…</p>
	{:else if list.rows.length}
		<label>
			Filter My Hikes
			<input
				type="search"
				autocomplete="off"
				spellcheck="false"
				placeholder="Names, notes and places"
				bind:value={query}
				oninput={() => selected.clear()}
			/>
		</label>
		<p class="hint" role="status">
			{rows.length ? rows.length.toLocaleString() + ' shown.' : 'No matches. Try another word.'} This
			filter stays in your browser.
		</p>
		<div class="tools">
			<label>
				Sort by <select bind:value={order}>
					<option value="newest">Newest</option>
					<option value="name">Name</option>
					<option value="longest">Longest</option>
					<option value="hilliest">Hilliest</option>
				</select>
			</label>
			<span role="status">{picks.length} selected</span>
		</div>
		{#if stale}<p role="alert">
				Your selection changed in another tab. Clear it and select the hikes again.
			</p>{/if}
		<ActionRow>
			<ActionButton unavailable={actions.busy || !selected.size} onclick={() => selected.clear()}>
				Clear Selection
			</ActionButton>
			<ActionButton
				unavailable={stale || !picks.length || actions.busy}
				onclick={() => void actions.download(picks)}
			>
				Download GPX
			</ActionButton>
			<ActionButton
				unavailable={stale || !picks.length || actions.busy || backups.busy || importer.busy}
				onclick={() =>
					void backups.start(
						picks.map(({ id, revision }) => ({ id, revision })),
						passphrase
					)}
			>
				Back Up Selection
			</ActionButton>
			<ActionButton
				variant="destructive"
				unavailable={stale || !picks.length || !actions.canDelete || importer.busy || backups.busy}
				onclick={() => void remove()}
			>
				Delete
			</ActionButton>
		</ActionRow>
		<p>
			Deleting stops shared links permanently, even if you undo. Keep this page open until it
			finishes.
		</p>
		<LibraryRows {rows} {href} {selected} onToggle={toggle} />
	{:else if !list.problem}
		<h2>No Hikes Yet</h2>
		<p>
			Your saved walks and trails appear here. Start with a GPX file, a waymarked trail or a trail
			you draw.
		</p>
		<ActionRow>
			<ActionButton variant="prominent" href={edit}>Import a GPX File</ActionButton>
			<ActionButton href={trails}>Browse Trails</ActionButton>
			<ActionButton href={make}>Make a Trail</ActionButton>
		</ActionRow>
	{/if}
</Screen>

<style>
	input {
		display: block;
		width: 100%;
	}

	.tools {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.tools,
	.hint {
		color: var(--secondary-label);
		font: var(--text-subheadline);
	}

	input,
	select {
		font: var(--text-headline);
		color: var(--label);
		background: var(--fill);
		min-height: var(--tap-target);
		padding: var(--space-2);
		border: 0;
		border-radius: var(--radius-control);
	}

	h2 {
		font: var(--text-title3);
	}
</style>
