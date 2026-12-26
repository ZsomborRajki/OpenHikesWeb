<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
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
	import LibraryTransfers from './LibraryTransfers.svelte';
	import type { ImportGpx } from './import-gpx.svelte.ts';
	import type { Backups } from './backup/backups.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		importer: ImportGpx;
		backups: Backups;
		list: LibraryList;
		actions: LibraryActions;
		totals: string;
		history: string;
		header: Snippet<[Snippet]>;
		restoreRow: ((complete: boolean) => boolean) | undefined;
		href: (address: string) => string;
	}
	let { list, actions, importer, backups, totals, history, header, restoreRow, href }: Props =
		$props();
	const query = $derived(list.query);
	let passphrase = $state('');
	const rows = $derived.by(() => {
		const parts = words(query);
		const visible = query.trim()
			? list.rows.filter((row) =>
					matchesWords(parts, [row.title, row.notes ?? '', ...row.placeNames])
				)
			: list.rows;
		return ordered(visible, list.order, language.locale);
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
		aria-label={t.filterHikes}
		autocomplete="off"
		spellcheck="false"
		placeholder={t.filterHint}
		value={query}
		oninput={(event) => list.filter(event.currentTarget.value)}
	/>
{/snippet}
<Screen>
	{@render header(search)}
	<ActionRow>
		<ActionButton id="open-totals" href={totals}>{t.totals}</ActionButton>
		<ActionButton id="open-history" href={history}>{t.history}</ActionButton>
	</ActionRow>
	<LibraryFeedback {actions} />
	<p class="hint">
		{t.libraryStorage}
	</p>
	<LibraryTransfers
		{importer}
		bind:passphrase
		{backups}
		count={list.rows.length}
		blocked={!list.ready || !!list.problem || actions.busy}
	/>
	{#if list.problem}
		<LibraryProblem problem={list.problem} />
		<ActionButton onclick={() => void list.refresh()}>{t.tryAgain}</ActionButton>
	{/if}
	{#if !list.ready}
		<p role="status">{t.openingLibrary}</p>
	{:else if list.rows.length}
		<p class="hint" role="status">
			{rows.length ? language.count(t.shownCount, rows.length) : t.noHikeMatches}
			{t.filterLocal}
		</p>
		<div class="tools">
			<label>
				{t.sortBy}
				<select
					value={list.order}
					onchange={(event) => list.sort(event.currentTarget.value as Order)}
				>
					<option value="newest">{t.newest}</option>
					<option value="name">{t.name}</option>
					<option value="longest">{t.longest}</option>
					<option value="hilliest">{t.hilliest}</option>
				</select>
			</label>
			<span role="status">{language.count(t.selectedCount, picks.length)}</span>
		</div>
		{#if stale}<p role="alert">
				{t.staleSelection}
			</p>{/if}
		<ActionRow>
			<ActionButton
				unavailable={actions.busy || !selected.size}
				onclick={() => list.clearSelection()}
			>
				{t.clearSelection}
			</ActionButton>
			<ActionButton
				unavailable={stale || !picks.length || actions.busy}
				onclick={() => void actions.download(picks, t.myHikes)}
			>
				{t.downloadGpx}
			</ActionButton>
			<ActionButton
				unavailable={stale || !picks.length || actions.busy || backups.busy || importer.busy}
				onclick={() =>
					void backups.start(
						language,
						picks.map(({ id, revision }) => ({ id, revision })),
						passphrase
					)}
			>
				{t.backupSelection}
			</ActionButton>
			<ActionButton
				variant="destructive"
				unavailable={stale || !picks.length || !actions.canDelete || importer.busy || backups.busy}
				onclick={() => void remove()}
			>
				{t.delete}
			</ActionButton>
		</ActionRow>
		<p>
			{t.deleteLinksWait}
		</p>
		<LibraryRows
			{restoreRow}
			{rows}
			{href}
			{selected}
			onToggle={(address, revision) => list.toggle(address, revision)}
		/>
	{:else if !list.problem}
		<h2>{t.noHikes}</h2>
		<p>
			{t.noHikesHint}
		</p>
	{/if}
</Screen>

<style>
	input {
		display: block;
		width: 100%;
		min-width: 0;
	}

	label,
	select {
		max-width: 100%;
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
