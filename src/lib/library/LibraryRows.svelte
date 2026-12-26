<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { formatDay } from '#lib/general/formatting.ts';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import { sketch } from './library-map.ts';
	import type { Summary } from './hike-library.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();

	let {
		restoreRow,
		rows,
		href,
		selected,
		onToggle
	}: {
		restoreRow: ((complete: boolean) => boolean) | undefined;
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
		if (total <= batch) return;
		// Yield to the browser between groups without waiting for a full
		// frame of the map to be painted for every 32 links.
		const { port1, port2 } = new MessageChannel();
		let shown = batch;
		function stop() {
			port1.onmessage = null;
			port1.close();
			port2.close();
		}
		port1.onmessage = () => {
			shown += batch;
			count = shown;
			if (shown < total) port2.postMessage(null);
			else stop();
		};
		port2.postMessage(null);
		return stop;
	});
	// A returned row may be in a later batch. Stop once focus is
	// restored or the reader has moved on.
	let pending = true;
	$effect(() => {
		if (!pending || !restoreRow) return;
		const complete = count >= rows.length;
		if (document.activeElement === document.body) pending = !restoreRow(complete);
		else pending = false;
	});
</script>

<GroupedList>
	{#each groups.slice(0, count / batch) as group, index (index)}
		{#each group as row (row.id)}
			{@const path = sketch(row.outline)}
			{@const d = row.figures.distanceMeters}
			{@const c = row.figures.ascentMeters}
			<li>
				<a id={'saved-' + row.address} href={href(row.address)}>
					<svg viewBox="0 0 100 100" aria-hidden="true">
						<path d={path} stroke="var(--secondary-label)" stroke-width="9" />
						<path d={path} stroke={row.tint} stroke-width="6" />
					</svg>
					<span class="text">
						<strong>{row.title}</strong>
						<span>{formatDay(row.date, language.locale)}</span>
						<span>
							{d === null ? t.distanceUnknown : units.format.distance(d)} · {c === null
								? t.climbUnknown
								: fill(t.climbValue, { distance: units.format.elevation(c) })}
						</span>
					</span>
				</a>
				<label>
					<input
						type="checkbox"
						aria-label={fill(t.selectHike, { name: row.title })}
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
