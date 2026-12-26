<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { formatMovingTime } from '#lib/general/formatting.ts';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import MonthChart from './MonthChart.svelte';
	import type { Totals } from './totals.ts';
	const language = useLanguage();
	const t = $derived(language.text);
	let { data, href }: { data: Totals; href: (address: string, record: string) => string } =
		$props();
	const units = useUnits();
	const format = $derived(units.format);
	const distance = (meters: number) => format.totalDistance(meters);
	const climb = (sum: Totals['all']) => format.elevation(sum.climb);
	const moving = (seconds: number) => formatMovingTime(seconds, units.locale);
	const number = (count: number) => count.toLocaleString(units.locale);
	const records = $derived({ Longest: t.longest, Highest: t.highest, Steepest: t.steepest });
</script>

{#snippet tile(title: string, text: string, previous?: string)}
	<div class="tile">
		<span>{title}</span>
		<strong>{text}</strong>
		{#if previous && data.last.hikes}<small>{data.lastYear} · {previous}</small>{/if}
	</div>
{/snippet}

{#snippet figures(sum: Totals['all'], previous?: Totals['all'])}
	<div class="tiles">
		{@render tile(t.climb, climb(sum), previous && climb(previous))}
		{@render tile(t.totalMoving, moving(sum.moving), previous && moving(previous.moving))}
		{@render tile(t.hikes, number(sum.hikes), previous && number(previous.hikes))}
		{@render tile(t.trails, number(sum.trails), previous && number(previous.trails))}
	</div>
{/snippet}

{#snippet record(
	id: 'Longest' | 'Highest' | 'Steepest',
	winner: Totals['longest'],
	value: (value: number) => string
)}
	{#if winner}
		<li>
			<a id={'record-' + id} href={href(winner.entry.address, id)}>
				<span>{records[id]} · {value(winner.value)}</span><strong>{winner.entry.title}</strong>
			</a>
		</li>
	{/if}
{/snippet}

<h2>{fill(t.soFar, { year: data.year })}</h2>
<div class="distance">
	<strong>{distance(data.thisYear.distance)}</strong>
	{#if data.highlight}
		<div
			aria-hidden="true"
			class="bar"
			style:width={String(data.highlight.current * 100) + '%'}
		></div>
		<p>{fill(t.lastByNow, { distance: distance(data.lastByNow.distance), year: data.lastYear })}</p>
		<div
			aria-hidden="true"
			class="bar previous"
			style:width={String(data.highlight.previous * 100) + '%'}
		></div>
		{#if data.highlight.standing === 'level'}
			<p>{t.aboutAsFar}</p>
		{:else if data.highlight.standing === 'ahead'}
			<p>{t.farther}</p>
		{:else}
			<p>{t.lessFar}</p>
		{/if}
	{/if}
</div>
{#if data.thisYear.hikes || data.last.hikes}
	<MonthChart {data} />
{:else}
	<p>{t.noRecent}</p>
{/if}
{@render figures(data.thisYear, data.last)}
{#if data.last.hikes}
	<p>{t.fullYear}</p>
{/if}
<h2>{t.records}</h2>
<GroupedList>
	{@render record('Longest', data.longest, distance)}
	{@render record('Highest', data.highest, (value) => format.elevation(value))}
	{@render record('Steepest', data.steepest, () =>
		fill(t.distanceUp, { distance: format.elevation(data.steepest?.entry.climb ?? 0) })
	)}
</GroupedList>
<p>{fill(t.steepestHint, { distance: format.axisDistance(1000, true) })}</p>
<h2>{t.allTime}</h2>
<div class="distance"><strong>{distance(data.all.distance)}</strong></div>
{@render figures(data.all)}

<style>
	.bar {
		background: var(--accent);
		height: var(--space-2);
		border-radius: var(--space-1);
		margin-block: var(--space-2);
	}

	.previous {
		background: var(--secondary-label);
	}

	a strong {
		font: var(--text-headline);
	}

	h2,
	.tile strong {
		font: var(--text-title3);
	}

	.tiles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
	}

	.tile,
	a {
		display: grid;
		padding: var(--space-3);
		gap: var(--space-1);
		overflow-wrap: anywhere;
	}

	.tile {
		border-radius: var(--radius-group);
		background: var(--group);
	}

	span,
	p,
	small {
		font: var(--text-footnote);
		color: var(--secondary-label);
	}

	a {
		outline-offset: calc(-1 * var(--space-1));
	}

	a:hover {
		background: var(--fill);
	}

	.distance strong {
		font: var(--text-large-title);
		color: var(--accent);
		overflow-wrap: anywhere;
	}
</style>
