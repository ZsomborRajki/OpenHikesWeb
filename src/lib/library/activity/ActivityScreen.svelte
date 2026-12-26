<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { fill } from '#lib/general/catalog.ts';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { formatMovingTime } from '#lib/general/formatting.ts';
	import LibraryProblem from '../LibraryProblem.svelte';
	import type { LibraryList } from '../library-list.svelte.ts';
	import { history, totals, type outings } from './totals.ts';
	import YearTotals from './YearTotals.svelte';
	const language = useLanguage();
	const t = $derived(language.text);
	let {
		view,
		list,
		now,
		entries,
		href,
		back,
		edit
	}: {
		view: 'history' | 'totals';
		list: LibraryList;
		now: Date;
		entries: ReturnType<typeof outings>;
		href: (address: string, record?: string) => string;
		back: string;
		edit: string;
	} = $props();
	const units = useUnits();
</script>

<div id="activity">
	<Screen>
		<ScreenHeader title={t[view]} back={{ label: t.myHikes, href: back }} />
		{#if list.problem}
			<LibraryProblem problem={list.problem} />
			<ActionButton onclick={() => void list.refresh()}>{t.tryAgain}</ActionButton>
		{:else if !list.ready}
			<p role="status">{t.openingLibrary}</p>
		{:else if !entries.length}
			<h2>{t.noWalks}</h2>
			<p>{t.noWalksHint}</p>
			<ActionButton href={edit}>{t.importFile}</ActionButton>
		{:else if view === 'history'}
			{#each history(entries, units.calendarLocale) as month (month.start)}
				<h2>{month.name}</h2>
				<GroupedList>
					{#each month.rows as row (row.id)}
						<li>
							<a id={'walk-' + row.address} href={href(row.address)}>
								<strong>{row.title}</strong>
								<span>{row.date}</span>
								<span>
									{units.format.totalDistance(row.distance)} · {fill(t.timeMoving, {
										time: formatMovingTime(row.moving, units.locale)
									})}
								</span>
							</a>
						</li>
					{/each}
				</GroupedList>
			{/each}
		{:else}
			<YearTotals data={totals(entries, now, units.calendarLocale)} {href} />
		{/if}
		<p class="hint">
			{t.timedHikes}
		</p>
		<p class="hint">
			{t.webWalks}
		</p>
	</Screen>
</div>

<style>
	h2 {
		font: var(--text-title3);
	}

	a,
	.hint {
		font: var(--text-subheadline);
		color: var(--secondary-label);
		overflow-wrap: anywhere;
	}

	a {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		outline-offset: calc(-1 * var(--space-1));
	}

	a:hover {
		background: var(--fill);
	}

	strong {
		font: var(--text-headline);
		color: var(--label);
	}
</style>
