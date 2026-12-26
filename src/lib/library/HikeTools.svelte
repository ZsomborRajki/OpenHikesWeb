<script lang="ts">
	import { tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import { boundedTitle, trimmedAsTheAppTrims } from '#lib/general/bounded-text.ts';
	import type { LibraryHike } from './hike-library.ts';
	import type { PersonalHike } from './personal-hike.svelte.ts';
	import type { LibraryActions } from './library-actions.svelte.ts';
	import LibraryProblem from './LibraryProblem.svelte';
	import { revertedHike } from './route-change.ts';
	let {
		model,
		hike,
		actions,
		onEdit,
		onDeleted
	}: {
		model: PersonalHike;
		hike: LibraryHike;
		actions: LibraryActions;
		onEdit: () => void;
		onDeleted: () => void;
	} = $props();
	let open = $state(false);
	let mode = $state<'Rename' | 'Color' | 'Notes' | 'Revert to Original'>('Rename');
	let raw = $state('');
	let notice = $state<HTMLParagraphElement>();
	let saved = $state('');
	let attempted = $state(false);
	const busy = $derived(model.busy || actions.busy);
	const title = $derived(boundedTitle(raw));
	const invalid = $derived(mode === 'Rename' && (!title || title !== trimmedAsTheAppTrims(raw)));
	function begin(field: typeof mode) {
		mode = field;
		raw = field === 'Rename' ? hike.title : field === 'Color' ? hike.tint : (hike.notes ?? '');
		saved = '';
		attempted = false;
		open = true;
	}
	function changed() {
		switch (mode) {
			case 'Rename':
				return { ...hike, title: title ?? hike.title };
			case 'Notes':
				return { ...hike, notes: raw || null };
			case 'Color':
				return { ...hike, tint: raw };
			case 'Revert to Original':
				return revertedHike(hike);
		}
	}
	async function save() {
		if (busy || invalid) return;
		attempted = true;
		if (await model.save(changed())) {
			saved = 'Changes saved.';
			open = false;
			if (mode === 'Revert to Original') {
				await tick();
				notice?.focus();
			}
		}
	}
	async function remove() {
		const version = model.version;
		if (version && (await actions.remove([version]))) onDeleted();
	}
</script>

<ActionRow>
	{#each ['Rename', 'Color', 'Notes'] as const as field (field)}
		<ActionButton unavailable={busy} onclick={() => begin(field)}>{field}</ActionButton>
	{/each}
	<ActionButton unavailable={busy} onclick={onEdit}>Edit Route</ActionButton>
	{#if hike.original}<ActionButton unavailable={busy} onclick={() => begin('Revert to Original')}>
			Revert to Original
		</ActionButton>{/if}
	<ActionButton
		variant="destructive"
		unavailable={model.busy || !actions.canDelete}
		onclick={() => void remove()}
	>
		Delete
	</ActionButton>
</ActionRow>
<p>Deleting stops shared links permanently. Undo restores only the hike.</p>
{#if saved}<p role="status" bind:this={notice} tabindex="-1">{saved}</p>{/if}
{#if actions.removed}<p>Return to My Hikes to undo the previous deletion.</p>{/if}
<LibraryProblem problem={actions.problem} />
{#if attempted && !open}<LibraryProblem problem={model.problem} />{/if}
<Dialog
	bind:open
	title={mode}
	message={mode === 'Revert to Original'
		? 'Replace all saved route edits with the original line? The name, color and notes stay the same.'
		: 'This change applies to your copy in this browser.'}
>
	<form
		onsubmit={(event) => {
			event.preventDefault();
			void save();
		}}
	>
		{#if mode === 'Rename'}
			<label>Name<input bind:value={raw} readonly={busy} /></label>
			{#if invalid}<p role="alert">Enter a name of 1 to 128 characters.</p>{/if}
		{:else if mode === 'Color'}
			<label>Route color<input type="color" bind:value={raw} disabled={busy} /></label>
		{:else if mode === 'Notes'}
			<label>Notes<textarea rows="5" bind:value={raw} readonly={busy}></textarea></label>
		{/if}
		{#if attempted}<LibraryProblem problem={model.problem} />{/if}
		<ActionRow>
			<ActionButton unavailable={busy} onclick={() => (open = false)}>Cancel</ActionButton>
			<ActionButton variant="prominent" unavailable={busy || invalid} submit>
				{mode === 'Revert to Original' ? 'Revert' : 'Save'}
			</ActionButton>
		</ActionRow>
	</form>
</Dialog>

<style>
	form,
	label {
		display: grid;
		min-width: 0;
		gap: var(--space-2);
	}

	input,
	textarea {
		width: 100%;
		min-width: 0;
		min-height: var(--tap-target);
		border-radius: var(--radius-control);
		padding: var(--space-2);
		border: 0;
		background: var(--group);
		color: var(--label);
		font: var(--text-body);
	}
</style>
