<!--
	What Edit Route offers beyond cutting the ends off, with two faces so the
	screen never offers both, as the iOS app's steps card has
	(RouteStepsCard.swift): Change a Stretch, the Whole Route menu, and Undo
	once there is something to take back; and while a stretch is picked out,
	what can be done with it — Follow Trails, Straighten, Remove — and Done.

	Every row is held while a way is being found, one change at a time, and
	says so under the card. A row the keyboard was on that goes away leaves
	the focus on the row that does the next thing: Change a Stretch, once a
	stretch is done with or Undo has nothing left to take back. Picking a
	stretch out puts it on the chart's first handle, which picks it.
-->
<script lang="ts">
	import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
	import Check from '@lucide/svelte/icons/check';
	import Flag from '@lucide/svelte/icons/flag';
	import Redo2 from '@lucide/svelte/icons/redo-2';
	import Repeat2 from '@lucide/svelte/icons/repeat-2';
	import Route from '@lucide/svelte/icons/route';
	import Scissors from '@lucide/svelte/icons/scissors';
	import Slash from '@lucide/svelte/icons/slash';
	import Spline from '@lucide/svelte/icons/spline';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import { tick } from 'svelte';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import { canStartLoopAtCut, keptEndsMeet, picksWholeLine } from './edit-session.ts';
	import EditorRow from './EditorRow.svelte';
	import type { RouteEditor } from './route-editor.svelte.ts';
	import WholeRouteMenu, { type MenuItem } from './WholeRouteMenu.svelte';

	interface Props {
		editor: RouteEditor;
		/** A stretch is being picked out: the keyboard goes to what picks it. */
		onBeganStretch: () => void;
	}

	let { editor, onBeganStretch }: Props = $props();

	const id = $props.id();
	const changeId = `${id}-change`;

	const session = $derived(editor.session);
	const held = $derived(!editor.canMakeSteps);
	const items = $derived(session === null ? [] : wholeRouteItems());

	function wholeRouteItems(): MenuItem[] {
		if (session === null) return [];
		const reverse = { label: 'Reverse', icon: ArrowLeftRight, onselect: () => editor.reverse() };
		if (session.line.shape === 'loop') {
			return [
				reverse,
				{
					label: 'Start Loop Here',
					icon: Flag,
					...(canStartLoopAtCut(session)
						? {}
						: { hint: 'Drag the start handle to the new start first.' }),
					onselect: () => editor.startLoopHere()
				}
			];
		}
		if (keptEndsMeet(session)) return [reverse];
		return [
			reverse,
			{ label: 'Out and Back', icon: Redo2, onselect: () => editor.outAndBack() },
			{ label: 'Close Loop', icon: Repeat2, onselect: () => void editor.closeLoop() }
		];
	}

	/** Focuses `target` once what changed has been drawn, if the keyboard is not somewhere else by then. */
	async function focusAfterwards(target: string): Promise<void> {
		await tick();
		const now = document.activeElement;
		if (now === null || now === document.body || !document.contains(now)) {
			document.getElementById(target)?.focus();
		}
	}

	async function beginStretch(): Promise<void> {
		editor.beginStretch();
		await tick();
		onBeganStretch();
	}

	/** A verb on the stretch: once it ends the stretch, the keyboard goes back to Change a Stretch. */
	async function onStretch(verb: () => void | Promise<void>): Promise<void> {
		await verb();
		await focusAfterwards(changeId);
	}

	async function undo(): Promise<void> {
		editor.undo();
		await focusAfterwards(changeId);
	}
</script>

{#if session !== null}
	<div class="steps">
		{#if session.isSelectingStretch}
			<section class="stretch" aria-labelledby="{id}-stretch">
				<h2 id="{id}-stretch">Stretch</h2>
				<GroupedList>
					<EditorRow
						label="Follow Trails"
						icon={Route}
						unavailable={held}
						busy={editor.isRouting}
						onclick={() => void onStretch(() => editor.followTrails())}
					/>
					<EditorRow
						label="Straighten"
						icon={Slash}
						unavailable={held}
						onclick={() => void onStretch(() => editor.straighten())}
					/>
					<EditorRow
						label="Remove"
						icon={Scissors}
						unavailable={held || picksWholeLine(session)}
						onclick={() => void onStretch(() => editor.takeOut())}
					/>
					<EditorRow
						label="Done"
						icon={Check}
						unavailable={held}
						onclick={() => void onStretch(() => editor.endStretch())}
					/>
				</GroupedList>
				<p class="footnote">
					Drag the two handles to the ends of the stretch, here or on the map, or move them with the
					arrow keys.
				</p>
			</section>
		{:else}
			<GroupedList>
				<EditorRow
					id={changeId}
					label="Change a Stretch"
					icon={Spline}
					unavailable={held}
					onclick={() => void beginStretch()}
				/>
				<WholeRouteMenu {items} unavailable={held} busy={editor.isRouting} />
				{#if session.steps.length > 0}
					<EditorRow
						label="Undo"
						icon={Undo2}
						unavailable={!editor.canUndo}
						onclick={() => void undo()}
					/>
				{/if}
			</GroupedList>
		{/if}
		<p class="status" role="status">{editor.isRouting ? 'Finding a path…' : ''}</p>
	</div>
{/if}

<style>
	.steps,
	.stretch {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		padding: 0 var(--space-4);
		color: var(--secondary-label);
		font: var(--text-subheadline-strong);
	}

	.footnote,
	.status {
		padding: 0 var(--space-4);
		color: var(--secondary-label);
		font: var(--text-footnote);
	}
</style>
