<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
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

	const language = useLanguage();
	const t = $derived(language.text);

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
	let mode = $state<'rename' | 'color' | 'notes' | 'revertOriginal'>('rename');
	let raw = $state('');
	let notice = $state<HTMLParagraphElement>();
	let saved = $state(false);
	let attempted = $state(false);
	const busy = $derived(model.busy || actions.busy);
	const title = $derived(boundedTitle(raw));
	const invalid = $derived(mode === 'rename' && (!title || title !== trimmedAsTheAppTrims(raw)));
	function begin(field: typeof mode) {
		mode = field;
		raw = field === 'rename' ? hike.title : field === 'color' ? hike.tint : (hike.notes ?? '');
		saved = false;
		attempted = false;
		open = true;
	}
	function changed() {
		switch (mode) {
			case 'rename':
				return { ...hike, title: title ?? hike.title };
			case 'notes':
				return { ...hike, notes: raw || null };
			case 'color':
				return { ...hike, tint: raw };
			case 'revertOriginal':
				return revertedHike(hike);
		}
	}
	async function save() {
		if (busy || invalid) return;
		attempted = true;
		if (await model.save(changed())) {
			saved = true;
			open = false;
			if (mode === 'revertOriginal') {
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
	{#each ['rename', 'color', 'notes'] as const as field (field)}
		<ActionButton unavailable={busy} onclick={() => begin(field)}>{t[field]}</ActionButton>
	{/each}
	<ActionButton unavailable={busy} onclick={onEdit}>{t.editRoute}</ActionButton>
	{#if hike.original}<ActionButton unavailable={busy} onclick={() => begin('revertOriginal')}>
			{t.revertOriginal}
		</ActionButton>{/if}
	<ActionButton
		variant="destructive"
		unavailable={model.busy || !actions.canDelete}
		onclick={() => void remove()}
	>
		{t.delete}
	</ActionButton>
</ActionRow>
<p>{t.deleteLinks}</p>
{#if saved}<p role="status" bind:this={notice} tabindex="-1">{t.changesSaved}</p>{/if}
{#if actions.removed}<p>{t.returnUndo}</p>{/if}
<LibraryProblem problem={actions.problem} />
{#if attempted && !open}<LibraryProblem problem={model.problem} />{/if}
<Dialog
	bind:open
	title={t[mode]}
	message={mode === 'revertOriginal' ? t.confirmRevert : t.changeLocal}
>
	<form
		onsubmit={(event) => {
			event.preventDefault();
			void save();
		}}
	>
		{#if mode === 'rename'}
			<label>{t.name}<input bind:value={raw} readonly={busy} /></label>
			{#if invalid}<p role="alert">{t.invalidName}</p>{/if}
		{:else if mode === 'color'}
			<label>{t.routeColor}<input type="color" bind:value={raw} disabled={busy} /></label>
		{:else if mode === 'notes'}
			<label>{t.notes}<textarea rows="5" bind:value={raw} readonly={busy}></textarea></label>
		{/if}
		{#if attempted}<LibraryProblem problem={model.problem} />{/if}
		<ActionRow>
			<ActionButton unavailable={busy} onclick={() => (open = false)}>{t.cancel}</ActionButton>
			<ActionButton variant="prominent" unavailable={busy || invalid} submit>
				{mode === 'revertOriginal' ? t.revert : t.save}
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
