<script lang="ts">
	import { formatDay, formatDistance, formatElevation } from '#lib/general/formatting.ts';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import { sketch } from './library-map.ts';
	import type { Summary } from './hike-library.ts';
	let {
		rows,
		href,
		selected,
		onToggle
	}: {
		rows: readonly Summary[];
		href: (address: string) => string;
		selected: ReadonlyMap<string, string>;
		onToggle: (address: string, revision: string) => void;
	} = $props();
	// Mount a screenful immediately. Give input and the map a turn between
	// groups so building the remaining links never holds up a scroll.
	const batch = 32;
	const groups = $derived(
		Array.from({ length: Math.ceil(rows.length / batch) }, (_, i) =>
			rows.slice(i * batch, (i + 1) * batch)
		)
	);
	let count = $derived(rows.length ? batch : 0);
	$effect(() => {
		const total = rows.length;
		let frame = 0;
		let shown = batch;
		function more() {
			shown += batch;
			count = shown;
			if (shown < total) frame = requestAnimationFrame(more);
		}
		if (total > batch) frame = requestAnimationFrame(more);
		return () => cancelAnimationFrame(frame);
	});
</script>

<GroupedList>
	{#each groups.slice(0, count / batch) as group, index (index)}
		{#each group as row (row.id)}
			{@const path = sketch(row.outline)}
			{@const d = row.figures.distanceMeters}
			{@const c = row.figures.ascentMeters}
			<li>
				<a href={href(row.address)}>
					<svg viewBox="0 0 100 100" aria-hidden="true">
						<path d={path} stroke="var(--secondary-label)" stroke-width="9" />
						<path d={path} stroke={row.tint} stroke-width="6" />
					</svg>
					<span class="text">
						<strong>{row.title}</strong>
						<span>{formatDay(row.date)}</span>
						<span>
							{d === null ? 'Distance unknown' : formatDistance(d)} · {c === null
								? 'Climb unknown'
								: formatElevation(c) + ' climb'}
						</span>
					</span>
				</a>
				<label>
					<input
						type="checkbox"
						aria-label={'Select ' + row.title}
						checked={selected.get(row.address) === row.revision}
						onchange={() => onToggle(row.address, row.revision)}
					/>
				</label>
			</li>
		{/each}
	{/each}
</GroupedList>

<style>
	li,
	a,
	label {
		display: flex;
		align-items: center;
	}

	li {
		content-visibility: auto;
		contain-intrinsic-block-size: auto var(--library-row);
	}

	a {
		flex: 1;
		min-width: 0;
		padding: var(--space-3);
		gap: var(--space-3);
		outline-offset: calc(-1 * var(--space-1));
	}

	a:hover {
		background: var(--fill);
	}

	svg {
		width: var(--tap-target);
		flex: none;
		fill: none;
		stroke-linecap: round;
	}

	.text {
		display: grid;
		font: var(--text-footnote);
		color: var(--secondary-label);
		overflow-wrap: anywhere;
	}

	strong {
		font: var(--text-headline);
		color: var(--label);
	}

	label {
		width: var(--tap-target);
		align-self: stretch;
		justify-content: center;
		cursor: pointer;
	}

	input {
		accent-color: var(--accent);
		width: var(--space-4);
		height: var(--space-4);
	}
</style>
