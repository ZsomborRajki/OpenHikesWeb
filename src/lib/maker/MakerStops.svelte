<!--
	The stops of the trail being drawn, in order: the iOS app's route
	section (TrailStopRow.swift), where the map is the only way to add one.

	Each row leads with its pin's number, then what the stop is called and
	the line that tells it from the others (`stop-line.ts`), and ends in the
	buttons that move it up or down the route or take it out, each named for
	the stop it acts on. A field still open says how to fill it. Under the
	stops, Back to Start closes the route into a loop and then stands for the
	way back, and Try Again asks again about a leg a region could not be read
	for.

	A row's leg into it that could not be routed wears a warning, which a
	screen reader hears in the row's words.
-->
<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Repeat from '@lucide/svelte/icons/repeat';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import X from '@lucide/svelte/icons/x';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import IconButton from '#lib/design/IconButton.svelte';
	import { formatDistance } from '#lib/general/formatting.ts';
	import { stopDetail, stopHeading } from './stop-line.ts';
	import {
		hasRetryableLegs,
		isWarning,
		lineMeters,
		noticeText,
		offersReturnToStart,
		roleOf,
		roleTitle,
		type StopSlot,
		type TrailDraft
	} from './trail-draft.ts';
	import { noticeOf, type TrailLeg } from './trail-leg.ts';
	import type { TrailMaker } from './trail-maker.svelte.ts';

	let { maker }: { maker: TrailMaker } = $props();

	const id = $props.id();

	const draft = $derived(maker.draft);
	const count = $derived(draft.stops.length);
	/** The leg back to the first stop, in a loop: the last leg. */
	const wayBack = $derived(draft.returnsToStart ? draft.legs.at(-1) : undefined);

	/** The leg that arrives at the stop at `index`, whose warning the row wears. */
	function legInto(of: TrailDraft, index: number): TrailLeg | undefined {
		return index === 0 ? undefined : of.legs[index - 1];
	}

	/** What a leg has to warn of, or `null` for nothing worth a warning. */
	function warningOf(leg: TrailLeg | undefined): string | null {
		const notice = leg === undefined ? null : noticeOf(leg.snap);
		return notice !== null && isWarning(notice) ? noticeText(notice) : null;
	}

	function openFieldTitle(slot: Extract<StopSlot, { kind: 'open' }>): string {
		return slot.role === 'start' ? 'Choose Start' : 'Choose Destination';
	}
</script>

<section class="route" aria-label="Stops">
	<GroupedList ordered>
		{#each maker.slots as slot (slot.kind === 'stop' ? slot.id : slot.role)}
			{#if slot.kind === 'open'}
				<li class="row open">
					<span class="dot hollow" aria-hidden="true"></span>
					<span class="words">
						<span class="heading">{openFieldTitle(slot)}</span>
						<span class="detail">Click the map to put it there.</span>
					</span>
				</li>
			{:else}
				{@const stop = draft.stops[slot.index]}
				{@const role = roleOf(draft, slot.index)}
				{@const title = roleTitle(role)}
				{@const warning = warningOf(legInto(draft, slot.index))}
				{#if stop}
					{@const detail = stopDetail(stop, role, maker.distancesAlongLine[slot.index] ?? 0)}
					<li class="row">
						<span class="dot" aria-hidden="true">{slot.index + 1}</span>
						<span class="words">
							<span class="heading">{stopHeading(stop, role)}</span>
							{#if detail !== null}<span class="detail">{detail}</span>{/if}
							{#if warning !== null}<span class="hidden">{warning}</span>{/if}
						</span>
						{#if warning !== null}
							<span class="warning" aria-hidden="true"><TriangleAlert size={18} /></span>
						{/if}
						<span class="buttons">
							<IconButton
								compact
								icon={ChevronUp}
								label="Move {title} Up"
								disabled={slot.index === 0}
								onclick={() => maker.reorderStop(slot.index, -1)}
							/>
							<IconButton
								compact
								icon={ChevronDown}
								label="Move {title} Down"
								disabled={slot.index === count - 1}
								onclick={() => maker.reorderStop(slot.index, 1)}
							/>
							<IconButton
								compact
								tone="destructive"
								icon={X}
								label="Remove {title}"
								onclick={() => maker.removeStop(slot.index)}
							/>
						</span>
					</li>
				{/if}
			{/if}
		{/each}
	</GroupedList>

	{#if draft.returnsToStart || offersReturnToStart(draft) || hasRetryableLegs(draft)}
		<GroupedList>
			{#if draft.returnsToStart}
				{@const warning = warningOf(wayBack)}
				<li class="row">
					<span class="dot glyph" aria-hidden="true"><Repeat size={14} /></span>
					<span class="words">
						<span class="heading">Back to Start</span>
						<span class="detail">The whole loop, {formatDistance(lineMeters(draft))}</span>
						{#if warning !== null}<span class="hidden">{warning}</span>{/if}
					</span>
					{#if warning !== null}
						<span class="warning" aria-hidden="true"><TriangleAlert size={18} /></span>
					{/if}
					<span class="buttons">
						<IconButton
							compact
							tone="destructive"
							icon={X}
							label="Remove the Way Back"
							onclick={() => maker.setReturnsToStart(false)}
						/>
					</span>
				</li>
			{:else if offersReturnToStart(draft)}
				<li>
					<button
						type="button"
						class="row action"
						aria-describedby="{id}-hint"
						onclick={() => maker.setReturnsToStart(true)}
					>
						<span class="dot glyph" aria-hidden="true"><Repeat size={14} /></span>
						<span class="heading">Back to Start</span>
					</button>
					<span class="hidden" id="{id}-hint">Ends the route where it starts</span>
				</li>
			{/if}
			{#if hasRetryableLegs(draft)}
				<li>
					<button type="button" class="row action" onclick={() => maker.retryRefusedLegs()}>
						<span class="dot glyph" aria-hidden="true"><RefreshCw size={14} /></span>
						<span class="heading">Try Again</span>
					</button>
				</li>
			{/if}
		</GroupedList>
	{/if}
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

	.open {
		color: var(--secondary-label);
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

	.action .heading {
		color: var(--accent);
	}

	.warning {
		display: grid;
		flex: none;
		color: var(--warning);
	}

	.buttons {
		display: flex;
		flex: none;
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
