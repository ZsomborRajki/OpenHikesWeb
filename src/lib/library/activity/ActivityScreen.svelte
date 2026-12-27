<script lang="ts">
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
		<ScreenHeader
			title={view === 'history' ? 'History' : 'Totals'}
			back={{ label: 'My Hikes', href: back }}
		/>
		{#if list.problem}
			<LibraryProblem problem={list.problem} />
			<ActionButton onclick={() => void list.refresh()}>Try Again</ActionButton>
		{:else if !list.ready}
			<p role="status">Opening My Hikes…</p>
		{:else if !entries.length}
			<h2>No Walks Yet</h2>
			<p>Save a GPX track with start and end times to see it here once it begins.</p>
			<ActionButton href={edit}>Import a GPX File</ActionButton>
		{:else if view === 'history'}
			{#each history(entries, units.locale) as month (month.start)}
				<h2>{month.name}</h2>
				<GroupedList>
					{#each month.rows as row (row.id)}
						<li>
							<a id={'walk-' + row.address} href={href(row.address)}>
								<strong>{row.title}</strong>
								<span>{row.date}</span>
								<span>
									{units.format.totalDistance(row.distance)} · {formatMovingTime(
										row.moving,
										units.locale
									)} moving
								</span>
							</a>
						</li>
					{/each}
				</GroupedList>
			{/each}
		{:else}
			<YearTotals data={totals(entries, now, units.locale)} {href} />
		{/if}
		<p class="hint">
			Each timed hike counts once, by its first timestamp in your time zone. Shared links have no
			start time. Trails saved from Browse don’t count.
		</p>
		<p class="hint">
			The web doesn’t track walks along saved trails, so your totals here may be lower than in the
			app.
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
