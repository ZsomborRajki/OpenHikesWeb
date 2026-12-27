<!--
	The stops of the trail being drawn, in order: the iOS app's route
	section (TrailStopRow.swift).

	Each row leads with its pin's number, then what the stop is called and
	the line that tells it from the others (`stop-line.ts`), and ends in the
	buttons that move it up or down the route or take it out, each named for
	the stop it acts on. Under a stop whose leg in has other ways on offer,
	a button for each takes it, as a click on it on the map does: the
	keyboard's way to them. A field still open says how to fill it. Under
	the stops, Back to Start closes the route into a loop and then stands for
	the way back, and Try Again asks again about a leg a region could not be
	read for.

	Under it all, the section's footer, as the app's is: the worst thing any
	leg has to say, the one sentence that says why a leg is dashed. Each
	row's own words carry its leg's, which a screen reader hears; a sighted
	reader sees which leg on the map, and a warning's glyph on its row.

	A button that moves its row, or takes it away, would leave the keyboard
	nowhere: the focus goes on to the button that does the next thing there.
-->
<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Repeat from '@lucide/svelte/icons/repeat';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import X from '@lucide/svelte/icons/x';
	import Search from '@lucide/svelte/icons/search';
	import type { Snippet } from 'svelte';
	import { isFull, placementOf, type StopPlacement } from './stop-placement.ts';
	import type { StopChoice } from './stop-places.ts';
	import { tick } from 'svelte';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import IconButton from '#lib/design/IconButton.svelte';

	import { stopDetail, stopHeading } from './stop-line.ts';
	import {
		hasRetryableLegs,
		isWarning,
		lineMeters,
		noticeText,
		offersReturnToStart,
		roleOf,
		roleTitle,
		worstNotice,
		type StopSlot,
		type TrailDraft
	} from './trail-draft.ts';
	import { noticeOf, type TrailLeg } from './trail-leg.ts';
	import type { TrailMaker } from './trail-maker.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();

	interface Props {
		maker: TrailMaker;
		touch: boolean;
		search: Snippet<[string, (choice: StopChoice) => void, () => void]>;
		onSearch: () => void;
	}

	let { maker, touch, search, onSearch }: Props = $props();

	const id = $props.id();

	let target = $state.raw<{ placement: StopPlacement; title: string }>();
	function choose(choice: StopChoice) {
		if (!target) return;
		maker.chooseStop(choice, target.placement);
		onSearch();
		void focusAfterwards(id + '-start', id + '-end', id + '-add');
	}
	let section = $state<HTMLElement>();

	const draft = $derived(maker.draft);
	const count = $derived(draft.stops.length);
	/** The leg back to the first stop, in a loop: the last leg. */
	const wayBack = $derived(draft.returnsToStart ? draft.legs.at(-1) : undefined);
	const notice = $derived(worstNotice(draft));

	/** The leg that arrives at the stop at `index`, whose notice the row carries. */
	function legInto(of: TrailDraft, index: number): TrailLeg | undefined {
		return index === 0 ? undefined : of.legs[index - 1];
	}

	/** What a leg has to say, or `null` for nothing. */
	function noticeTextOf(leg: TrailLeg | undefined): string | null {
		const said = leg === undefined ? null : noticeOf(leg.snap);
		return said === null ? null : noticeText(t, said);
	}

	/** Whether a leg has something wrong to say, which its row's glyph shows. */
	function warns(leg: TrailLeg | undefined): boolean {
		const said = leg === undefined ? null : noticeOf(leg.snap);
		return said !== null && isWarning(said);
	}

	function openFieldTitle(slot: Extract<StopSlot, { kind: 'open' }>): string {
		return slot.role === 'start' ? t.chooseStart : t.chooseDestination;
	}

	function buttonId(job: 'up' | 'down' | 'remove', stopId: string): string {
		return `${id}-${job}-${stopId}`;
	}

	/** Focuses the first of the elements `ids` name that is there and can be pressed, or the section. */
	async function focusAfterwards(...ids: string[]): Promise<void> {
		await tick();
		const target = ids
			.map((each) => document.getElementById(each))
			.find((element) => element !== null && !element.hasAttribute('disabled'));
		(target ?? section)?.focus();
	}

	/** Moves a stop up or down, and keeps the focus on its button that moves it on, or back. */
	function reorder(index: number, by: -1 | 1): void {
		const stop = draft.stops[index];
		maker.reorderStop(index, by);
		if (stop === undefined) return;
		const [onward, back] = by < 0 ? (['up', 'down'] as const) : (['down', 'up'] as const);
		void focusAfterwards(buttonId(onward, stop.id), buttonId(back, stop.id));
	}

	export function removeStop(stopId: string): void {
		const index = draft.stops.findIndex((stop) => stop.id === stopId);
		if (index >= 0) remove(index);
	}

	/** Takes a stop out, and puts the focus on the Remove button of the row that took its place. */
	function remove(index: number): void {
		maker.removeStop(index);
		const left = maker.draft.stops;
		const next = left[Math.min(index, left.length - 1)];
		void focusAfterwards(...(next === undefined ? [] : [buttonId('remove', next.id)]));
	}

	/** Back to Start, or the way back taken out: the focus on the row that stands in its place. */
	function returnToStart(returns: boolean): void {
		maker.setReturnsToStart(returns);
		void focusAfterwards(returns ? `${id}-remove-way-back` : `${id}-back-to-start`);
	}

	function retry(): void {
		maker.retryRefusedLegs();
		void focusAfterwards(`${id}-try-again`);
	}
</script>

{#snippet ways(leg: TrailLeg | undefined, legIndex: number, into: string | null)}
	{#if leg !== undefined && leg.alternatives.length > 0}
		<span class="ways">
			{#each leg.alternatives as way, alternative (alternative)}
				{const distance = $derived(units.format.roadDistance(way.distanceMeters))}
				<button
					type="button"
					class="way"
					aria-label={into === null
						? fill(t.takeWayBack, { distance })
						: fill(t.takeWayTo, { distance, stop: into })}
					onclick={() => maker.chooseAlternative(legIndex, alternative)}
				>
					{fill(t.takeWay, { distance })}
				</button>
			{/each}
		</span>
	{/if}
{/snippet}

{#snippet legNotice(leg: TrailLeg | undefined)}
	{const said = $derived(noticeTextOf(leg))}
	{#if said !== null}<span class="hidden">{said}</span>{/if}
{/snippet}

{#snippet legMark(leg: TrailLeg | undefined)}
	{#if warns(leg)}
		<span class="mark" aria-hidden="true"><TriangleAlert size={18} /></span>
	{/if}
{/snippet}

<section class="route" aria-label={t.stops} tabindex="-1" bind:this={section}>
	<GroupedList ordered>
		{#each maker.slots as slot (slot.kind === 'stop' ? slot.id : slot.role)}
			{#if slot.kind === 'open'}
				<li>
					<button
						type="button"
						class="row action"
						aria-describedby="{id}-{slot.role}-hint"
						aria-haspopup="dialog"
						id="{id}-{slot.role}"
						onclick={(event) => {
							event.currentTarget.focus({ preventScroll: true });
							target = {
								title: openFieldTitle(slot),
								placement: { kind: 'field', role: slot.role }
							};
						}}
					>
						<span class="dot hollow" aria-hidden="true"></span>
						<span class="words">
							<span class="heading">{openFieldTitle(slot)}</span>
						</span><Search aria-hidden="true" size={18} />
					</button>
					<span class="hidden" id="{id}-{slot.role}-hint">
						{touch ? t.searchTap : t.searchClick}
					</span>
				</li>
			{:else}
				{const stop = $derived(draft.stops[slot.index])}
				{const role = $derived(roleOf(draft, slot.index))}
				{const title = $derived(roleTitle(t, role))}
				{const leg = $derived(legInto(draft, slot.index))}
				{#if stop}
					{const detail = $derived(
						stopDetail(t, stop, role, maker.distancesAlongLine[slot.index] ?? 0, units.format)
					)}
					<li class="row" data-stop-id={stop.id}>
						<span class="dot" aria-hidden="true">{slot.index + 1}</span>
						<span class="words">
							<span class="heading">{stopHeading(t, stop, role, units.format)}</span>
							{#if detail !== null}<span class="detail">{detail}</span>{/if}
							{@render legNotice(leg)}
							{@render ways(leg, slot.index - 1, title)}
						</span>
						{@render legMark(leg)}
						<span class="buttons">
							<IconButton
								compact
								id={buttonId('up', stop.id)}
								icon={ChevronUp}
								label={fill(t.moveUp, { stop: title })}
								disabled={slot.index === 0}
								onclick={() => reorder(slot.index, -1)}
							/>
							<IconButton
								compact
								id={buttonId('down', stop.id)}
								icon={ChevronDown}
								label={fill(t.moveDown, { stop: title })}
								disabled={slot.index === count - 1}
								onclick={() => reorder(slot.index, 1)}
							/>
							<IconButton
								compact
								id={buttonId('remove', stop.id)}
								tone="destructive"
								icon={X}
								label={fill(t.removeStop, { stop: title })}
								onclick={() => remove(slot.index)}
							/>
						</span>
					</li>
				{/if}
			{/if}
		{/each}
	</GroupedList>

	{#if !isFull(draft)}
		<GroupedList>
			<li>
				<button
					type="button"
					class="row action"
					id="{id}-add"
					aria-haspopup="dialog"
					onclick={(event) => {
						event.currentTarget.focus({ preventScroll: true });
						target = { title: t.addStop, placement: placementOf(draft) };
					}}
				>
					<span class="dot glyph"><Search aria-hidden="true" size={18} /></span><span
						class="heading"
					>
						{t.addStop}
					</span>
				</button>
			</li>
		</GroupedList>
	{/if}
	{#if target}
		{@render search(target.title, choose, () => (target = undefined))}
	{/if}
	{#if draft.returnsToStart || offersReturnToStart(draft) || hasRetryableLegs(draft)}
		<GroupedList>
			{#if draft.returnsToStart}
				<li class="row">
					<span class="dot glyph" aria-hidden="true"><Repeat size={14} /></span>
					<span class="words">
						<span class="heading">{t.backToStart}</span>
						<span class="detail">
							{fill(t.wholeLoop, { distance: units.format.roadDistance(lineMeters(draft)) })}
						</span>
						{@render legNotice(wayBack)}
						{@render ways(wayBack, draft.legs.length - 1, null)}
					</span>
					{@render legMark(wayBack)}
					<span class="buttons">
						<IconButton
							compact
							id="{id}-remove-way-back"
							tone="destructive"
							icon={X}
							label={t.removeWayBack}
							onclick={() => returnToStart(false)}
						/>
					</span>
				</li>
			{:else if offersReturnToStart(draft)}
				<li>
					<button
						type="button"
						class="row action"
						id="{id}-back-to-start"
						aria-describedby="{id}-hint"
						onclick={() => returnToStart(true)}
					>
						<span class="dot glyph" aria-hidden="true"><Repeat size={14} /></span>
						<span class="heading">{t.backToStart}</span>
					</button>
					<span class="hidden" id="{id}-hint">{t.loopHint}</span>
				</li>
			{/if}
			{#if hasRetryableLegs(draft)}
				<li>
					<button type="button" class="row action" id="{id}-try-again" onclick={retry}>
						<span class="dot glyph" aria-hidden="true"><RefreshCw size={14} /></span>
						<span class="heading">{t.tryAgain}</span>
					</button>
				</li>
			{/if}
		</GroupedList>
	{/if}

	<!-- Always there, so a screen reader hears each notice as it comes. -->
	<p class={['notice', { warning: notice !== null && isWarning(notice) }]} role="status">
		{#if notice !== null}
			{#if isWarning(notice)}<TriangleAlert size={16} aria-hidden="true" />{/if}
			<span>{noticeText(t, notice)}</span>
		{/if}
	</p>
</section>

<style>
	.route {
		display: grid;
		gap: var(--space-2);
	}

	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		width: 100%;
		min-height: var(--tap-target);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
		text-align: start;
	}

	.action:focus-visible {
		outline-offset: calc(-1 * var(--space-1));
	}

	.dot {
		display: grid;
		flex: none;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--accent);
		color: var(--on-accent);
		font: var(--text-caption);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.hollow {
		border: 2px solid var(--secondary-label);
		background: none;
	}

	.glyph {
		background: none;
		color: var(--accent);
	}

	.words {
		display: grid;
		flex: 1;
		gap: 2px;
		min-width: 0;
	}

	.heading {
		font: var(--text-body);
		overflow-wrap: anywhere;
	}

	.detail {
		color: var(--secondary-label);
		font: var(--text-subheadline);
		font-variant-numeric: tabular-nums;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
	}

	.way {
		min-height: var(--tap-target-compact);
		color: var(--accent);
		font: var(--text-subheadline);
		font-variant-numeric: tabular-nums;
		text-align: start;
	}

	.action .heading {
		color: var(--accent);
	}

	.mark {
		display: grid;
		flex: none;
		color: var(--warning);
	}

	.buttons {
		display: flex;
		flex: none;
	}

	.notice {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		padding: 0 var(--space-4);
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

	.warning {
		color: var(--warning);
	}

	.hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
