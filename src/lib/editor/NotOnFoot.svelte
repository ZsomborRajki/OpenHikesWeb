<!--
	Not on Foot: the ends of the line the hiker did not walk, each with the
	press that takes it off, as the iOS app offers them
	(RouteTrimDetails.swift:66-110). Nothing while a stretch is picked out,
	or once a cut already stands at or inside an end.

	An offer taken goes away: the keyboard goes on to the other, or, with
	none left, to wherever the screen says the cut is.
-->
<script lang="ts">
	import Car from '@lucide/svelte/icons/car';
	import { tick } from 'svelte';
	import GroupedList from '#lib/design/GroupedList.svelte';

	import { carriedEndAt, type EditSession } from './edit-session.ts';
	import EditorRow from './EditorRow.svelte';
	import type { CutHandle } from './route-trim.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	const units = useUnits();

	interface Props {
		session: EditSession;
		/** Whether a cut can be made just now. */
		unavailable: boolean;
		onTakeOff: (handle: CutHandle) => void;
		/** The last offer was taken while the keyboard was on it. */
		onAllTaken: (handle: CutHandle) => void;
	}

	let { session, unavailable, onTakeOff, onAllTaken }: Props = $props();

	const id = $props.id();

	const offers = $derived(
		(['start', 'end'] as const).flatMap((handle) => {
			const carried =
				handle === 'start' ? session.line.carriedEnds.leading : session.line.carriedEnds.trailing;
			return carried === null || carriedEndAt(session, handle) === null
				? []
				: [{ handle, meters: carried.carriedMeters }];
		})
	);

	async function takeOff(handle: CutHandle): Promise<void> {
		onTakeOff(handle);
		await tick();
		if (document.activeElement !== document.body) return;
		const other = document.getElementById(`${id}-${handle === 'start' ? 'end' : 'start'}`);
		if (other === null) onAllTaken(handle);
		else other.focus();
	}
</script>

{#if offers.length > 0}
	<section class="offers" aria-labelledby="{id}-title">
		<h2 id="{id}-title">Not on Foot</h2>
		<GroupedList>
			{#each offers as offer (offer.handle)}
				<EditorRow
					id="{id}-{offer.handle}"
					label="Remove {units.format.distance(offer.meters)} at the {offer.handle === 'start'
						? 'Start'
						: 'End'}"
					icon={Car}
					{unavailable}
					onclick={() => void takeOff(offer.handle)}
				/>
			{/each}
		</GroupedList>
	</section>
{/if}

<style>
	.offers {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		padding: 0 var(--space-4);
		color: var(--secondary-label);
		font: var(--text-subheadline-strong);
	}
</style>
