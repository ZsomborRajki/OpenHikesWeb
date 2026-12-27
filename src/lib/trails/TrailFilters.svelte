<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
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

	const language = useLanguage();
	const t = $derived(language.text);

	const units = useUnits();

	let { filters, choose }: { filters: TrailFilters; choose: (filters: TrailFilters) => void } =
		$props();
	const names = $derived({ lwn: t.local, rwn: t.regional, nwn: t.national, iwn: t.international });
	const networks = $derived({
		lwn: t.localNetwork,
		rwn: t.regionalNetwork,
		nwn: t.nationalNetwork,
		iwn: t.internationalNetwork
	});
	let problem = $state<'range' | 'length' | 'invalid'>();
	let expanded = $state(false);
	let summary = $state<HTMLElement>();
	let min = $derived(lengthDraft(expanded ? filters.minimum : null));
	let max = $derived(lengthDraft(expanded ? filters.maximum : null));
	const miles = $derived(units.format.road !== 'metric');
	const symbol = $derived(miles ? t.miles : t.kilometers);
	function lengthLabel(value: number) {
		return units.format.filterBound(Number(shownLength(lengthDraft(value), miles)));
	}
	const active = $derived(descriptions(filters));

	function descriptions({ minimum, maximum, loops, network, color, sort }: TrailFilters) {
		const parts = [];
		if (minimum !== null) parts.push(fill(t.atLeast, { length: lengthLabel(minimum) }));
		if (maximum !== null) parts.push(fill(t.atMost, { length: lengthLabel(maximum) }));
		if (loops) parts.push(t.loops);
		if (network) parts.push(networks[network]);
		if (color)
			parts.push(fill(t.waymarks, { color: t[color].toLocaleLowerCase(language.language) }));
		if (sort !== 'distance') parts.push(sort === 'length' ? t.byLength : t.byName);
		return formatList(parts, language.language);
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
		{t.filterSort}{#if active}<span>{active}</span>{/if}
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
					{fill(t.minimum, { unit: symbol })}<input
						name="min"
						inputmode="decimal"
						value={shownLength(min, miles)}
						oninput={(event) => {
							min = { text: event.currentTarget.value, miles };
						}}
					/>
				</label>
				<label>
					{fill(t.maximum, { unit: symbol })}<input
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
						{#if problem === 'range'}{t.minExceedsMax}
						{:else}{t.lengthHint}
							{#if miles}{fill(t.lengthLimit, { length: lengthLabel(MAX_KILOMETERS) })}{/if}
						{/if}
					</p>
				{/if}
				<label class="loop">
					<input type="checkbox" name="loops" value="1" checked={filters.loops} />
					{t.loopsOnly}
				</label>
				<label>
					{t.network}
					<select name="network" value={filters.network ?? ''}>
						<option value="">{t.all}</option>
						{#each NETWORKS as network (network)}<option value={network}>
								{names[network]}
							</option>{/each}
					</select>
				</label>
				<label>
					{t.waymarkColor}
					<select name="color" value={filters.color ?? ''}>
						<option value="">{t.all}</option>
						{#each COLORS as color (color)}<option value={color}>
								{t[color]}
							</option>{/each}
					</select>
				</label>
				<label class="wide">
					{t.sortBy}
					<select name="sort" value={filters.sort}>
						<option value="distance">{t.centerDistance}</option>
						<option value="length">{t.length}</option>
						<option value="name">{t.name}</option>
					</select>
				</label>
				<ActionButton onclick={() => apply(ALL_TRAILS)}>{t.reset}</ActionButton>
				<ActionButton variant="prominent" submit>{t.apply}</ActionButton>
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
