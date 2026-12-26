<!--
	Edit a GPX File: a file chosen, or dropped anywhere on the page, opened
	in Edit Route. The file is read here and goes nowhere; the edit lives on
	this page until saved or downloaded.

	Until a file is open, the screen says what it is for and offers a button
	to choose one, and a drop where a pointer can make one: a touch screen
	has none. A file that is no line says why in plain words and what to
	do next; one past the app's limit is turned away before it is read. A
	file of several tracks offers them, one at a time, and each keeps its
	edit while the file is open. Another file can be dropped or chosen at any
	time, and replaces the one open, edits and all, once it opens.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import FileUp from '@lucide/svelte/icons/file-up';
	import { tick } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import type { TextFile } from '#lib/general/file-saver.ts';
	import type { GpxProblem } from '#lib/hikes/gpx/gpx-reader.ts';
	import EditorScreen from './EditorScreen.svelte';
	import type { RouteEditor } from './route-editor.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		saveCopyAction: Snippet<[boolean]>;
		editor: RouteEditor;
		back: { href: string; label: string } | { onclick: () => void; label: string };
		onSave: (file: TextFile) => void;
	}

	let { saveCopyAction, editor, back, onSave }: Props = $props();

	const id = $props.id();

	/** A touch screen, which drops no file on a page. */
	const touch = new MediaQuery('pointer: coarse');

	let picker = $state<HTMLInputElement>();
	let opened = $state<HTMLElement>();
	let problem = $state<GpxProblem | null>(null);
	let isReading = $state(false);
	let request = 0;
	let isDraggedOver = $state(false);

	const source = $derived(editor.source?.kind === 'file' ? editor.source : null);

	const PROBLEMS: Readonly<Record<GpxProblem, string>> = $derived({
		unreadable: t.fileUnreadable,
		notGpx: t.notGpx,
		noTrack: t.noTrack,
		tooShort: t.onePoint,
		tooLarge: t.fileTooLarge
	});

	async function open(file: File | undefined): Promise<void> {
		if (file === undefined) return;
		problem = null;
		isReading = true;
		const current = ++request;
		const outcome = await editor.openFileFrom(file);
		if (current !== request) return;
		isReading = false;
		if (outcome === null) return;
		if (!outcome.ok) {
			problem = outcome.problem;
			return;
		}
		await tick();
		opened?.focus();
	}

	function choose(event: Event & { currentTarget: HTMLInputElement }): void {
		void open(event.currentTarget.files?.[0]);
		// The same file chosen again is a choice too.
		event.currentTarget.value = '';
	}

	function carriesFiles(event: DragEvent): boolean {
		return event.dataTransfer?.types.includes('Files') === true;
	}

	function dragOver(event: DragEvent): void {
		if (!carriesFiles(event)) return;
		event.preventDefault();
		isDraggedOver = true;
	}

	function drop(event: DragEvent): void {
		if (!carriesFiles(event)) return;
		event.preventDefault();
		isDraggedOver = false;
		void open(event.dataTransfer?.files[0]);
	}
</script>

<svelte:window
	ondragover={dragOver}
	ondragleave={(event) => {
		// Only once the pointer has left the window.
		if (event.relatedTarget === null) isDraggedOver = false;
	}}
	ondrop={drop}
/>

<input
	bind:this={picker}
	class="picker"
	type="file"
	accept=".gpx,application/gpx+xml"
	aria-label={t.gpxFile}
	tabindex="-1"
	onchange={choose}
/>

{#snippet problemText()}
	{#if problem !== null}<p class="problem" role="alert">{PROBLEMS[problem]}</p>{/if}
{/snippet}

{#if source === null}
	<Screen>
		<ScreenHeader title={t.editFile} {back} />
		<div class="drop" class:dragged={isDraggedOver}>
			<FileUp size={40} strokeWidth={1.5} aria-hidden="true" />
			<p>
				{#if touch.current}
					{t.chooseGpxHint}
				{:else}
					{t.dropGpxHint}
				{/if}
			</p>
			<ActionButton variant="prominent" icon={FileUp} onclick={() => picker?.click()}>
				{t.chooseFile}
			</ActionButton>
		</div>
		<p class="status" role="status">{isReading ? t.readingFile : ''}</p>
		{@render problemText()}
		<p class="footnote">
			{t.filePrivacy}
		</p>
	</Screen>
{:else}
	<EditorScreen {editor} {back} {onSave}>
		{#snippet saveCopy()}{@render saveCopyAction(isReading)}{/snippet}
		<div class="file">
			<p class="from" tabindex="-1" bind:this={opened}>{fill(t.fromFile, { name: source.name })}</p>
			{#if source.lineCount > 1}
				<label class="track" for="{id}-track">
					<span>{t.track}</span>
					<select
						id="{id}-track"
						value={source.lineIndex}
						onchange={(event) => {
							editor.openFileLine(Number(event.currentTarget.value));
						}}
					>
						{#each editor.fileLines as name, index (index)}
							<option value={index}>
								{name ??
									fill(t.trackNumber, { number: (index + 1).toLocaleString(language.locale) })}
							</option>
						{/each}
					</select>
				</label>
			{/if}
			<ActionButton icon={FileUp} onclick={() => picker?.click()}>{t.openAnotherFile}</ActionButton>
			<p class="status" role="status">{isReading ? t.readingFile : ''}</p>
			{@render problemText()}
		</div>
	</EditorScreen>
{/if}

<style>
	.picker {
		display: none;
	}

	.drop {
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		padding: var(--space-6) var(--space-4);
		border: 2px dashed var(--separator);
		border-radius: var(--radius-group);
		color: var(--secondary-label);
		text-align: center;
		transition: border-color var(--duration-quick) ease-out;
	}

	.drop p {
		color: var(--label);
		font: var(--text-body);
	}

	.dragged {
		border-color: var(--accent);
	}

	.file {
		display: grid;
		justify-items: start;
		gap: var(--space-2);
	}

	.from {
		font: var(--text-subheadline);
		overflow-wrap: anywhere;
	}

	.track {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font: var(--text-subheadline);
	}

	select {
		min-height: var(--tap-target-compact);
		padding: 0 var(--space-2);
		border: 0.5px solid var(--separator);
		border-radius: var(--radius-control);
		background: var(--group);
		font: var(--text-subheadline);
	}

	.problem {
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius-control);
		background: var(--fill);
		color: var(--destructive);
		font: var(--text-subheadline);
	}

	.status,
	.footnote {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}
</style>
