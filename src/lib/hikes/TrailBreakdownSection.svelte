<!--
	A breakdown, drawn: its title, a bar of its shares, a legend that reads
	the bar out, and a footnote saying how much of the route it describes. The
	iOS app's `TrailBreakdownSection`
	(OpenHikes/Hikes/Trail/TrailBreakdownSection.swift), drawn once for surface
	and difficulty alike, so a fix to one is a fix to both. What each category
	is called, and its color, is the caller's to say.

	The bar leads with what the line mostly was, in the breakdown's own order.
	Its segments meet flush, and the last takes whatever width is left, so
	the bar always ends where its track does and no gap reads as a category
	of its own. To a screen reader it is one image, named for the breakdown,
	described by its shares. Each legend row is one item with one name, read
	as the app's VoiceOver reads it: what the category is, then how much of
	the line. Its parts, laid out on a grid, would otherwise be four stops.

	There is no placeholder and no error: whoever shows this has a breakdown
	to show.
-->
<script lang="ts" generics="Category extends string">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import { formatList, formatPercent } from '#lib/general/formatting.ts';
	import type { TrailBreakdown } from '#lib/routing/trail-breakdown.ts';

	import type { Presentation } from './trail-legend.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	const units = useUnits();

	interface Props {
		/** The block's heading, and the noun its bar is named by. */
		title: string;
		/** Who measured it, as a sentence with no full stop, which the footnote ends or carries on. */
		source: string;
		partial: string;
		label: string;
		breakdown: TrailBreakdown<Category>;
		categories: Readonly<Record<Category, Presentation>>;
	}

	let { title, source, partial, label, breakdown, categories }: Props = $props();

	/**
	 * Above this share of the route described, the footnote says nothing of
	 * the rest, which is less than the rounding of the figures beside it: the
	 * app's `fullCoverageThreshold`.
	 */
	const WHOLLY_DESCRIBED = 0.995;

	const id = $props.id();

	/** A legend row, as one name: “Gravel, Gravel and compacted hardcore, 17%, 898 m”. */
	function rowName(share: TrailBreakdown<Category>['shares'][number]): string {
		const { name, summary }: Presentation = categories[share.category];
		return `${t[name]}, ${t[summary]}, ${formatPercent(share.fraction, units.locale)}, ${units.format.distance(share.meters, 'long')}`;
	}

	const description = $derived(
		formatList(
			breakdown.shares.map((share) =>
				fill(t.share, {
					percent: formatPercent(share.fraction, units.locale),
					category: t[categories[share.category].name]
				})
			),
			language.language
		)
	);
	const footnote = $derived(
		breakdown.surveyedFraction >= WHOLLY_DESCRIBED
			? `${source}.`
			: fill(partial, { percent: formatPercent(breakdown.surveyedFraction, units.locale) })
	);
</script>

<div class="breakdown">
	<h3 id="{id}-title">{title}</h3>
	<div class="bar" role="img" aria-label={label} aria-describedby="{id}-bar">
		{#each breakdown.shares as share (share.category)}
			<span
				class="segment"
				style:background-color={categories[share.category].color}
				style:width="{share.fraction * 100}%"
			></span>
		{/each}
	</div>
	<p id="{id}-bar" hidden>{description}</p>
	<ul class="legend" aria-labelledby="{id}-title">
		{#each breakdown.shares as share (share.category)}
			<li class="share" aria-label={rowName(share)}>
				<span class="swatch" style:background-color={categories[share.category].color}></span>
				<span class="name" aria-hidden="true">{t[categories[share.category].name]}</span>
				<span class="summary" aria-hidden="true">{t[categories[share.category].summary]}</span>
				<span class="percent" aria-hidden="true">
					{formatPercent(share.fraction, units.locale)}
				</span>
				<span class="length" aria-hidden="true">{units.format.distance(share.meters)}</span>
			</li>
		{/each}
	</ul>
	<p class="footnote">{footnote}</p>
</div>

<style>
	.breakdown {
		display: grid;
		gap: var(--space-3);
	}

	h3 {
		font: var(--text-subheadline-strong);
	}

	.bar {
		display: flex;
		height: 14px;
		overflow: hidden;
		border-radius: 999px;
		background: var(--trail-track);
	}

	.segment {
		flex: none;
		forced-color-adjust: none;
	}

	/* The last takes what is left, so the bar ends flush with its track. */
	.segment:last-child {
		flex: 1;
	}

	.legend {
		display: grid;
		gap: var(--space-2);
	}

	.share {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		column-gap: var(--space-3);
		align-items: baseline;
	}

	.swatch {
		grid-row: 1 / span 2;
		align-self: center;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		forced-color-adjust: none;
	}

	.name {
		grid-column: 2;
		font: var(--text-subheadline);
		overflow-wrap: anywhere;
	}

	.summary {
		grid-column: 2;
		color: var(--secondary-label);
		font: var(--text-caption);
		overflow-wrap: anywhere;
	}

	.percent {
		grid-row: 1;
		grid-column: 3;
		justify-self: end;
		font: var(--text-subheadline-strong);
		font-variant-numeric: tabular-nums;
	}

	.length {
		grid-row: 2;
		grid-column: 3;
		justify-self: end;
		color: var(--secondary-label);
		font: var(--text-caption);
		font-variant-numeric: tabular-nums;
	}

	.footnote {
		color: var(--secondary-label);
		font: var(--text-caption);
	}
</style>
