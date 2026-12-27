<script lang="ts">
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { formatMovingTime } from '#lib/general/formatting.ts';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import MonthChart from './MonthChart.svelte';
	import type { Totals } from './totals.ts';
	let { data, href }: { data: Totals; href: (address: string, record: string) => string } =
		$props();
	const units = useUnits();
	const format = $derived(units.format);
	const distance = (meters: number) => format.totalDistance(meters);
	const climb = (sum: Totals['all']) => format.elevation(sum.climb);
	const moving = (seconds: number) => formatMovingTime(seconds, units.locale);
	const number = (count: number) => count.toLocaleString(units.locale);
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
		{@render tile('Climb', climb(sum), previous && climb(previous))}
		{@render tile('Moving time', moving(sum.moving), previous && moving(previous.moving))}
		{@render tile('Hikes', number(sum.hikes), previous && number(previous.hikes))}
		{@render tile('Trails', number(sum.trails), previous && number(previous.trails))}
	</div>
{/snippet}

{#snippet record(label: string, winner: Totals['longest'], value: (value: number) => string)}
	{#if winner}
		<li>
			<a id={'record-' + label} href={href(winner.entry.address, label)}>
				<span>{label} · {value(winner.value)}</span><strong>{winner.entry.title}</strong>
			</a>
		</li>
	{/if}
{/snippet}

<h2>{data.year} so far</h2>
<div class="distance">
	<strong>{distance(data.thisYear.distance)}</strong>
	{#if data.highlight}
		<div
			aria-hidden="true"
			class="bar"
			style:width={String(data.highlight.current * 100) + '%'}
		></div>
		<p>{distance(data.lastByNow.distance)} by this time in {data.lastYear}</p>
		<div
			aria-hidden="true"
			class="bar previous"
			style:width={String(data.highlight.previous * 100) + '%'}
		></div>
		{#if data.highlight.standing === 'level'}
			<p>You’ve hiked about as far as this time last year.</p>
		{:else if data.highlight.standing === 'ahead'}
			<p>You’ve hiked farther than you had by this time last year.</p>
		{:else}
			<p>You’ve hiked less than you had by this time last year.</p>
		{/if}
	{/if}
</div>
{#if data.thisYear.hikes || data.last.hikes}
	<MonthChart {data} />
{:else}
	<p>No hikes this year or last year.</p>
{/if}
{@render figures(data.thisYear, data.last)}
{#if data.last.hikes}
	<p>Last year’s monthly distances and figures cover the full year.</p>
{/if}
<h2>Records</h2>
<GroupedList>
	{@render record('Longest', data.longest, distance)}
	{@render record('Highest', data.highest, (value) => format.elevation(value))}
	{@render record(
		'Steepest',
		data.steepest,
		() => format.elevation(data.steepest?.entry.climb ?? 0) + ' up'
	)}
</GroupedList>
<p>Steepest compares climb per distance on hikes of at least {format.axisDistance(1000, true)}.</p>
<h2>All Time</h2>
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
