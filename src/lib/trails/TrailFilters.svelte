<script lang="ts">
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import { formatList } from '#lib/general/formatting.ts';
	import { COLORS } from './curated-trail-facts.ts';
	import {
		ALL_TRAILS,
		MAX_KILOMETERS,
		NETWORKS,
		lengthDraft,
		shownLength,
		readFilters,
		type TrailFilters
	} from './trail-filters.ts';

	const units = useUnits();

	let { filters, choose }: { filters: TrailFilters; choose: (filters: TrailFilters) => void } =
		$props();
	const names = { lwn: 'Local', rwn: 'Regional', nwn: 'National', iwn: 'International' };
	let problem = $state<'range' | 'length' | 'invalid'>();
	let expanded = $state(false);
	let summary = $state<HTMLElement>();
	let min = $derived(lengthDraft(expanded ? filters.minimum : null));
	let max = $derived(lengthDraft(expanded ? filters.maximum : null));
	const miles = $derived(units.format.road !== 'metric');
	const symbol = $derived(miles ? 'mi' : 'km');
	function lengthLabel(value: number) {
		return units.format.filterBound(Number(shownLength(lengthDraft(value), miles)));
	}
	const active = $derived(descriptions(filters));

	function descriptions({ minimum, maximum, loops, network, color, sort }: TrailFilters) {
		const parts = [];
		if (minimum !== null) parts.push('at least ' + lengthLabel(minimum));
		if (maximum !== null) parts.push('up to ' + lengthLabel(maximum));
		if (loops) parts.push('loops only');
		if (network) parts.push(names[network].toLowerCase() + ' network');
		if (color) parts.push(color + ' waymarks');
		if (sort !== 'distance') parts.push('by ' + sort);
		return formatList(parts);
	}

	function apply(next: TrailFilters) {
		problem = undefined;
		expanded = false;
		summary?.focus();
		choose(next);
	}

	function submit(form: HTMLFormElement) {
		const params = new SvelteURLSearchParams();
		for (const [name, value] of new FormData(form))
			if (typeof value === 'string') params.set(name, value.trim());
		const next = readFilters(params, { min, max });
		if (typeof next !== 'string') apply(next);
		else problem = next;
	}
</script>

<details
	bind:open={expanded}
	ontoggle={() => {
		problem = undefined;
	}}
>
	<summary bind:this={summary}>
		Filter and Sort{#if active}<span>{active}</span>{/if}
	</summary>
	{#if expanded}
		{#key filters}
			<form
				onsubmit={(e) => {
					e.preventDefault();
					submit(e.currentTarget);
				}}
			>
				<label>
					Minimum ({symbol})<input
						name="min"
						inputmode="decimal"
						value={shownLength(min, miles)}
						oninput={(event) => {
							min = { text: event.currentTarget.value, miles };
						}}
					/>
				</label>
				<label>
					Maximum ({symbol})<input
						name="max"
						inputmode="decimal"
						value={shownLength(max, miles)}
						oninput={(event) => {
							max = { text: event.currentTarget.value, miles };
						}}
					/>
				</label>
				{#if problem}
					<p role="alert">
						{#if problem === 'range'}Minimum length must be at most the maximum.
						{:else}Enter a nonnegative length with up to six digits and three decimal places, or
							leave it blank.
							{#if miles}The limit is {lengthLabel(MAX_KILOMETERS)}.{/if}
						{/if}
					</p>
				{/if}
				<label class="loop">
					<input type="checkbox" name="loops" value="1" checked={filters.loops} /> Loops only
				</label>
				<label>
					Network
					<select name="network" value={filters.network ?? ''}>
						<option value="">All</option>
						{#each NETWORKS as network (network)}<option value={network}>
								{names[network]}
							</option>{/each}
					</select>
				</label>
				<label>
					Waymark color
					<select name="color" value={filters.color ?? ''}>
						<option value="">All</option>
						{#each COLORS as color (color)}<option value={color}>
								{color.charAt(0).toUpperCase() + color.slice(1)}
							</option>{/each}
					</select>
				</label>
				<label class="wide">
					Sort by
					<select name="sort" value={filters.sort}>
						<option value="distance">Distance from map center</option>
						<option value="length">Length</option>
						<option value="name">Name</option>
					</select>
				</label>
				<ActionButton onclick={() => apply(ALL_TRAILS)}>Reset</ActionButton>
				<ActionButton variant="prominent" submit>Apply</ActionButton>
			</form>
		{/key}
	{/if}
</details>

<style>
	details {
		background: var(--group);
		border-radius: var(--radius-control);
		padding-inline: var(--space-3);
	}

	summary {
		cursor: pointer;
		color: var(--accent);
		font: var(--text-headline);
		padding-block: var(--space-3);
	}

	span {
		display: block;
		color: var(--secondary-label);
		font: var(--text-subheadline);
	}

	form {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-3);
		padding-bottom: var(--space-3);
	}

	label {
		display: grid;
		gap: var(--space-1);
		font: var(--text-subheadline-strong);
	}

	input:not([type='checkbox']),
	select {
		font: var(--text-body);
		min-height: var(--tap-target);
		color: var(--label);
		background: var(--fill);
		border: var(--map-rule) solid var(--secondary-label);
		border-radius: var(--radius-control);
		min-width: 0;
		width: 100%;
		padding-inline: var(--space-2);
	}

	.loop,
	.wide,
	p {
		grid-column: 1/-1;
	}

	.loop {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: var(--tap-target);
		cursor: pointer;
	}

	input[type='checkbox'] {
		accent-color: var(--accent);
	}

	p {
		color: var(--warning);
		font: var(--text-subheadline);
	}
</style>
