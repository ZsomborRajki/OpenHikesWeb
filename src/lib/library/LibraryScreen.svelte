<script lang="ts">
	import { words, matchesWords } from '#lib/general/name-words.ts';
	import type { Snippet } from 'svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Screen from '#lib/design/Screen.svelte';

	import { ordered, type Order } from './hike-order.ts';
	import type { LibraryList } from './library-list.svelte.ts';
	import type { LibraryActions } from './library-actions.svelte.ts';
	import LibraryRows from './LibraryRows.svelte';
	import LibraryProblem from './LibraryProblem.svelte';
	import LibraryFeedback from './LibraryFeedback.svelte';
	interface Props {
		list: LibraryList;
		actions: LibraryActions;
		header: Snippet<[Snippet]>;
		restoreRow: ((complete: boolean) => boolean) | undefined;
		href: (address: string) => string;
	}
	let { list, actions, header, restoreRow, href }: Props = $props();
	const query = $derived(list.query);
	const rows = $derived.by(() => {
		const parts = words(query);
		const visible = query.trim()
			? list.rows.filter((row) =>
					matchesWords(parts, [row.title, row.notes ?? '', ...row.placeNames])
				)
			: list.rows;
		return ordered(visible, list.order);
	});
	const selected = $derived(list.selected);
	const picks = $derived(rows.filter((row) => selected.get(row.address) === row.revision));
	const stale = $derived(picks.length !== selected.size);
	async function remove() {
		if (await actions.remove(picks)) list.clearSelection();
	}
</script>

{#snippet search()}
	<input
		type="search"
		aria-label="Filter My Hikes"
		autocomplete="off"
		spellcheck="false"
		placeholder="Filter names, notes and places"
		value={query}
		oninput={(event) => list.filter(event.currentTarget.value)}
	/>
{/snippet}
<Screen>
	{@render header(search)}
	<LibraryFeedback {actions} />
	<p class="hint">
		Saved only in this browser. The browser may remove hikes, even with persistent storage. Download
		a copy to keep.
	</p>
	{#if list.problem}
		<LibraryProblem problem={list.problem} />
		<ActionButton onclick={() => void list.refresh()}>Try Again</ActionButton>
	{/if}
	{#if !list.ready}
		<p role="status">Opening My Hikes…</p>
	{:else if list.rows.length}
		<p class="hint" role="status">
			{rows.length ? rows.length.toLocaleString() + ' shown.' : 'No matches. Try another word.'} This
			filter stays in your browser.
		</p>
		<div class="tools">
			<label>
				Sort by <select
					value={list.order}
					onchange={(event) => list.sort(event.currentTarget.value as Order)}
				>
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
			<ActionButton
				unavailable={actions.busy || !selected.size}
				onclick={() => list.clearSelection()}
			>
				Clear Selection
			</ActionButton>
			<ActionButton
				unavailable={stale || !picks.length || actions.busy}
				onclick={() => void actions.download(picks)}
			>
				Download GPX
			</ActionButton>
			<ActionButton
				variant="destructive"
				unavailable={stale || !picks.length || !actions.canDelete}
				onclick={() => void remove()}
			>
				Delete
			</ActionButton>
		</ActionRow>
		<LibraryRows
			{restoreRow}
			{rows}
			{href}
			{selected}
			onToggle={(address, revision) => list.toggle(address, revision)}
		/>
	{:else if !list.problem}
		<h2>No Hikes Yet</h2>
		<p>
			Your saved walks and trails appear here. Start with a GPX file, a waymarked trail or a trail
			you draw.
		</p>
	{/if}
</Screen>

<style>
	input {
		display: block;
		width: 100%;
		min-width: 0;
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
