<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { formatList } from '#lib/general/formatting.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import type { Totals } from './totals.ts';
	const language = useLanguage();
	const t = $derived(language.text);
	let { data }: { data: Totals } = $props();
	const units = useUnits();
	let active = $state(false);
	const compare = $derived(data.last.hikes > 0);
	const rows = $derived(
		data.columns
			.filter((c) => compare || c.current)
			.map(({ current, previous, key }) => ({
				key,
				short: current?.short ?? previous?.short,
				name: current?.name ?? previous?.name,
				current,
				previous
			}))
	);
	const peak = $derived(
		Math.max(...rows.flatMap((row) => [row.current?.distance ?? 0, row.previous?.distance ?? 0]))
	);
	let chosen = $state<string>();
	const index = $derived.by(() => {
		const selected = rows.findIndex((row) => row.key === chosen);
		if (selected !== -1) return selected;
		return Math.max(
			0,
			rows.findIndex((row) => row.current?.distance === peak || row.previous?.distance === peak)
		);
	});
	function read(month: Totals['current'][number] | undefined, year: string) {
		return month
			? month.period + ' · ' + units.format.totalDistance(month.distance)
			: fill(t.noSuchMonth, { year });
	}
	const selected = $derived(rows[index]);
	const current = $derived(read(selected?.current, data.year));
	const previous = $derived(read(selected?.previous, data.lastYear));
	function choose(value: number) {
		chosen = rows[Math.max(0, Math.min(rows.length - 1, value))]?.key;
	}
	function keydown(event: KeyboardEvent) {
		const keys: Partial<Record<string, number>> = {
			Home: 0,
			End: rows.length - 1,
			ArrowRight: index + 1,
			ArrowUp: index + 1,
			ArrowLeft: index - 1,
			ArrowDown: index - 1
		};
		const value = keys[event.key];
		if (value === undefined) return;
		event.preventDefault();
		active = true;
		choose(value);
	}
	function point(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!event.isPrimary) return;
		active = true;
		const target = event.currentTarget;
		if (event.type === 'pointerdown') {
			target.focus({ preventScroll: true });
			target.setPointerCapture(event.pointerId);
		}
		const { left, width } = target.getBoundingClientRect();
		choose(Math.floor(((event.clientX - left) / width) * rows.length));
	}
	function height(meters = 0) {
		return (peak ? (100 * meters) / peak : 0).toString() + '%';
	}
</script>

<div class="card">
	{#if compare}<div class="key previous">
			{active ? previous : data.lastYear + ' · ' + units.format.totalDistance(data.last.distance)}
		</div>{/if}
	<div class="key">
		{active ? current : data.year + ' · ' + units.format.totalDistance(data.thisYear.distance)}
	</div>
	<div
		class="plot"
		role="slider"
		tabindex="0"
		aria-label={t.monthlyDistance}
		aria-valuemin={1}
		aria-valuemax={rows.length}
		aria-valuenow={index + 1}
		aria-valuetext={compare ? formatList([current, previous], units.locale) : current}
		onfocus={() => (active = true)}
		onblur={() => (active = false)}
		onpointerleave={(event) => {
			if (!event.currentTarget.matches(':focus')) active = false;
		}}
		onpointerdown={point}
		onpointermove={point}
		onkeydown={keydown}
	>
		{#each rows as row, i (row.key)}
			<div class:chosen={active && index === i}>
				<div class="bars">
					{#if compare}<span class="previous" style:height={height(row.previous?.distance)}
						></span>{/if}
					<span style:height={height(row.current?.distance)}></span>
				</div>
				<span>{row.short}</span>
			</div>
		{/each}
	</div>
	<details>
		<summary>{t.monthlyDistances}</summary>
		<table>
			<thead>
				<tr>
					<th>{t.month}</th><th>{data.year}</th>{#if compare}<th>{data.lastYear}</th>{/if}
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.key)}
					<tr>
						<th scope="row">
							{compare && row.previous && row.current && row.previous.name !== row.current.name
								? formatList([row.current.name, row.previous.name], units.locale)
								: row.name}
						</th>
						<td>{row.current ? units.format.totalDistance(row.current.distance) : '—'}</td>
						{#if compare}<td>
								{row.previous ? units.format.totalDistance(row.previous.distance) : '—'}
							</td>{/if}
					</tr>
				{/each}
			</tbody>
		</table>
	</details>
</div>

<style>
	.card {
		padding: var(--space-3);
		border-radius: var(--radius-group);
		background: var(--group);
		font: var(--text-footnote);
		overflow-wrap: anywhere;
		min-width: 0;
	}

	.key::before {
		content: '';
		display: inline-block;
		width: var(--space-2);
		height: var(--space-2);
		background: var(--accent);
		margin-right: var(--space-2);
	}

	.plot {
		display: flex;
		margin-top: var(--space-2);
		touch-action: pan-y;
		cursor: crosshair;
		user-select: none;
		font: var(--text-caption);
	}

	.plot > div {
		flex: 1;
		min-width: 0;
		text-align: center;
		padding: var(--space-1) 0;
	}

	.chosen {
		background: var(--fill-pressed);
		border-radius: var(--space-1);
	}

	.bars {
		height: var(--monthly-chart);
		display: flex;
		align-items: end;
		justify-content: center;
		gap: var(--map-rule);
		border-bottom: var(--map-rule) solid var(--separator);
	}

	.bars span {
		width: 37%;
		background: var(--accent);
		border-radius: var(--space-1) var(--space-1) 0 0;
	}

	.bars .previous,
	.key.previous::before {
		background: var(--secondary-label);
	}

	summary {
		cursor: pointer;
		color: var(--accent);
		font: var(--text-subheadline-strong);
		padding-block: var(--space-3);
	}

	table {
		width: 100%;
		table-layout: fixed;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	td,
	th {
		padding-block: var(--space-1);
	}

	th:first-child {
		text-align: left;
	}
</style>
