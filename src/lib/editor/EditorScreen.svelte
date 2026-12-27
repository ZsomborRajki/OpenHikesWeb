<!--
	Edit Route: a hike's line cut and changed step by step, the iOS app's
	screen of that name (RouteTrimView.swift), with a GPX file as the way
	out where the app saves.

	In order, as the app has them: the trimmer and what it leaves; Not on
	Foot; the steps; how to pull the line on the map; then what to do with
	the edit, which the app keeps in its toolbar, always in reach, and so
	before the figures here; what the edited line adds up to; and what is
	kept where. A step refused says why in an alert, as the app's does, and
	the focus goes back to where it was. Every gesture on the map has a way
	by the keyboard but the pull, whose way is Change a Stretch, as in the app.
-->
<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { Snippet } from 'svelte';
	import { tick } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import HistoryControls from '#lib/design/HistoryControls.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import type { TextFile } from '#lib/general/file-saver.ts';
	import { figureTiles } from '#lib/hikes/hike-figures.ts';
	import HikeStatistics from '#lib/hikes/HikeStatistics.svelte';
	import { distanceBasis } from './editable-line.ts';
	import type { EditLinkProblem } from './edit-link.ts';
	import EditorActions from './EditorActions.svelte';
	import EditorSteps from './EditorSteps.svelte';
	import NotOnFoot from './NotOnFoot.svelte';
	import type { EditRefusal, RouteEditor } from './route-editor.svelte.ts';
	import TrimChart from './TrimChart.svelte';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();

	interface Props {
		saveCopy?: Snippet;
		editor: RouteEditor;
		back:
			| { readonly href: string; readonly label: string }
			| { readonly onclick: () => void; readonly label: string };
		/** Why the address's edit could not be read, or `null` when it could. */
		linkProblem?: EditLinkProblem | null;
		onSave: (file: TextFile) => void;
		/** What goes under the title: a file's other lines, to choose from. */
		children?: Snippet;
	}

	let { saveCopy, editor, back, linkProblem = null, onSave, children }: Props = $props();

	const id = $props.id();

	/** A touch screen, whose reader taps the map. */
	const touch = new MediaQuery('pointer: coarse');

	let chart = $state<TrimChart>();
	let pullTip = $state<HTMLElement>();

	const line = $derived(editor.line);
	const session = $derived(editor.session);
	const basis = $derived(line === null ? null : distanceBasis(line));

	const isFile = $derived(editor.source?.kind === 'file');
	/** Whether the line is as it was opened: no step made, and nothing cut off. */
	const isAsOpened = $derived(session !== null && session.steps.length === 0 && !editor.hasChanges);

	const REFUSALS: Readonly<Record<EditRefusal, { title: string; message: string }>> = $derived({
		noMappedWay: {
			title: t.noMappedTrail,
			message: t.moveHandles
		},
		trailsUnreachable: {
			title: t.trailsUnreachable,
			message: t.tryStraightening
		},
		tooMuchToKeep: {
			title: t.tooLongToRedraw,
			message: t.pickShorter
		},
		tooManySteps: {
			title: t.tooManyChanges,
			message: t.downloadToEdit
		}
	});
	const refusal = $derived(editor.refusal === null ? null : REFUSALS[editor.refusal]);

	function linkProblemText(problem: EditLinkProblem): string {
		return problem === 'otherLine' ? t.editVersion : t.editUnreadable;
	}

	function download(title: string): void {
		const outcome = editor.download(title);
		if (outcome.ok) onSave(outcome.file);
	}

	async function letGo(): Promise<void> {
		editor.letGo();
		await tick();
		pullTip?.focus();
	}
	function escape(): void {
		if (chart?.cancelDrag()) return;
		if (editor.grip !== null) void letGo();
		else if (session?.isSelectingStretch) {
			editor.cancelStretch();
			chart?.focusHandle('start');
		}
	}
</script>

{#if line !== null && session !== null && basis !== null}
	<Screen>
		<ScreenHeader title={t.editRoute} subtitle={line.unnamed ? t.hike : line.title} {back} />

		{#if linkProblem !== null}
			<p class="problem" role="alert">{linkProblemText(linkProblem)}</p>
		{/if}

		{@render children?.()}

		<TrimChart
			bind:this={chart}
			{session}
			profile={editor.profile}
			{basis}
			color={line.tint ?? 'var(--route-color)'}
			onMove={(handle, meters) => {
				editor.moveCut(handle, meters);
			}}
			onTake={() => {
				editor.beginDrag();
			}}
		/>

		<NotOnFoot
			{session}
			unavailable={!editor.canMakeSteps}
			onTakeOff={(handle) => {
				editor.takeOff(handle);
			}}
			onAllTaken={(handle) => chart?.focusHandle(handle)}
		/>

		<HistoryControls {t} model={editor} onEscape={escape} />
		<EditorSteps {editor} onBeganStretch={() => chart?.focusHandle('start')} />

		{#if !session.isSelectingStretch}
			<div class="pull">
				<p class="tip" tabindex="-1" bind:this={pullTip}>
					{#if editor.grip === null}
						{touch.current ? t.tapPull : t.clickPull}
					{:else}
						{t.dragSpot}
					{/if}
				</p>
				{#if editor.grip !== null}
					<ActionButton onclick={() => void letGo()}>{t.letGo}</ActionButton>
				{/if}
			</div>
		{/if}

		<EditorActions
			canStartOver={editor.canMakeSteps && (editor.hasChanges || session.steps.length > 0)}
			title={line.unnamed ? t.hike : line.title}
			onDownload={download}
			onStartOver={() => {
				editor.startOver();
			}}
		/>
		{@render saveCopy?.()}

		<section class="figures" aria-labelledby="{id}-figures">
			<h2 id="{id}-figures">{t.figures}</h2>
			{#if editor.figures !== null}
				<HikeStatistics
					tiles={figureTiles(
						{ figures: editor.figures, route: editor.editedRoute },
						units.format,
						t
					)}
				/>
			{/if}
			<p class="footnote">
				{#if editor.source?.kind === 'library' && isAsOpened}{t.libraryFigures}{:else if editor.source?.kind === 'trail' && isAsOpened}
					{t.trailFigures}
				{:else if editor.figures === line.figures}
					{t.hikeFigures}
				{:else if isFile && isAsOpened}
					{t.fileFigures}
				{:else}
					{t.editedFigures}
				{/if}
			</p>
		</section>

		<p class="footnote">
			{#if editor.source?.kind === 'library'}{t.libraryEditHint}{:else if editor.source?.kind === 'trail'}
				{t.trailEditHint}
			{:else if isFile}
				{t.fileEditHint}
			{:else}
				{t.hikeEditHint}
			{/if}
		</p>
	</Screen>

	<Dialog
		bind:open={
			() => refusal !== null,
			(open) => {
				if (!open) editor.dismissRefusal();
			}
		}
		title={refusal?.title ?? ''}
		message={refusal?.message ?? ''}
	>
		<ActionButton variant="prominent" onclick={() => editor.dismissRefusal()}>{t.ok}</ActionButton>
	</Dialog>
{/if}

<style>
	.problem {
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius-control);
		background: var(--fill);
		color: var(--destructive);
		font: var(--text-subheadline);
	}

	.pull {
		display: grid;
		justify-items: start;
		gap: var(--space-2);
	}

	.tip,
	.footnote {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

	.tip {
		padding: 0 var(--space-4);
	}

	.figures {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		font: var(--text-headline);
	}
</style>
