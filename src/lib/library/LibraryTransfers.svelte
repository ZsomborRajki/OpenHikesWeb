<script lang="ts">
	import { tick } from 'svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import LibraryProblem from './LibraryProblem.svelte';
	import type { Backups } from './backup/backups.svelte.ts';
	import type { Refusal } from './import-file.ts';
	import type { ImportGpx } from './import-gpx.svelte.ts';

	let {
		importer,
		backups,
		count,
		blocked
	}: { importer: ImportGpx; backups: Backups; count: number; blocked: boolean } = $props();
	let picker: HTMLInputElement;
	let folder: HTMLInputElement;
	let restore: HTMLInputElement;
	let report = $state<HTMLParagraphElement>();
	const unavailable = $derived(blocked || importer.busy || backups.busy);
	const result = $derived(backups.result);
	const reasons: Record<Refusal['problem'], string> = {
		unreadable: 'The GPX file or saved hike couldn’t be read.',
		notGpx: 'Choose a .gpx file.',
		tooShort: 'Only one point.',
		noTrack: 'No track or route.',
		tooLarge: 'Over 32 MiB, 500,000 points or 50 tracks, or nested too deeply.',
		conflict: 'Already saved.',
		file: 'Couldn’t open this file or folder.',
		blocked: 'Close other OpenHikes tabs.',
		full: 'Free space on this device.',
		unavailable: 'Check storage permissions.',
		missing: 'The hike disappeared. Try again.',
		newer: 'Reload OpenHikes.',
		invalid: 'Check the name and route.'
	};
	$effect.pre(() => {
		if (importer.refused && document.activeElement?.id === 'stop-import')
			void tick().then(() => report?.focus());
	});
	async function start(input: File[] | DataTransfer) {
		if (unavailable) return;
		await importer.start(input);
	}
	function choose(input: HTMLInputElement) {
		if (input.files?.length) void start(Array.from(input.files));
		input.value = '';
	}
	function drop(event: DragEvent) {
		if (!event.dataTransfer?.types.includes('Files')) return;
		event.preventDefault();
		if (event.type === 'drop') void start(event.dataTransfer);
	}
</script>

<svelte:window ondragover={drop} ondrop={drop} />
<input
	hidden
	type="file"
	multiple
	accept=".gpx,application/gpx+xml"
	aria-label="GPX files"
	bind:this={picker}
	onchange={() => choose(picker)}
/>
<input
	hidden
	type="file"
	multiple
	webkitdirectory
	aria-label="GPX folder"
	bind:this={folder}
	onchange={() => choose(folder)}
/>
<input
	hidden
	type="file"
	accept=".zip,application/zip"
	aria-label="Backup ZIP"
	bind:this={restore}
	onchange={() => {
		const file = restore.files?.[0];
		if (file && !unavailable) void backups.start(file);
		restore.value = '';
	}}
/>
<ActionRow>
	<ActionButton {unavailable} onclick={() => picker.click()}>Import GPX Files</ActionButton>
	<ActionButton {unavailable} onclick={() => folder.click()}>Choose Folder</ActionButton>
</ActionRow>
<p>
	Or drop files or a folder here. Each track uses its first timed point for the date, or today if
	untimed.
</p>
<p tabindex="-1" role="status" bind:this={report}>
	{#if importer.busy}
		{importer.total
			? 'Imported ' +
				String(importer.added) +
				' hikes. Checked ' +
				String(importer.done) +
				' of ' +
				String(importer.total) +
				' files.'
			: 'Reading folder…'}
	{:else if importer.refused}
		{importer.stopped ? 'Import stopped.' : 'Import complete.'}
		{importer.added} added. {importer.refused.length} skipped. {importer.done} of {importer.total} files
		checked.
	{/if}
</p>
{#if importer.busy}
	<ActionButton id="stop-import" unavailable={importer.stopping} onclick={() => importer.stop()}>
		{importer.stopping ? 'Stopping…' : 'Stop Import'}
	</ActionButton>
{:else if importer.refused}
	{#if importer.refused.length}
		<details>
			<summary>Skipped files and tracks</summary>
			<ul>
				{#each importer.refused as failure, i (i)}
					<li>{failure.name} — {reasons[failure.problem]}</li>
				{/each}
			</ul>
		</details>
	{/if}
{/if}
{#if count >= 10}<p>
		<strong>{count} hikes in this browser.</strong> Keep a recent backup somewhere safe.
	</p>{/if}
<p>
	Keep the unencrypted ZIP private. It includes all hikes, originals, notes and sources. Restore
	skips saved hikes.
</p>
<ActionRow>
	<ActionButton unavailable={unavailable || !count} onclick={() => void backups.start(null)}>
		Back Up My Hikes
	</ActionButton>
	<ActionButton {unavailable} onclick={() => restore.click()}>Restore</ActionButton>
</ActionRow>
<p>
	Android v1 ZIPs import routes, places, dates, notes and tint. The web uses opaque colors and drops
	Android transparency. Keep the ZIP for photos, raw recordings, walk history and other Android
	details.
</p>
{#if backups.busy}
	<p role="status">Working on your backup…</p>
{:else if result?.status === 'failed'}
	{#if result.problem === 'damaged'}
		<p role="alert">
			This backup is damaged or unsupported. Choose an intact OpenHikes backup ZIP. No hikes were
			added.
		</p>
	{:else if result.problem === 'large'}
		<p role="alert">
			This backup or one of its records is too large. Limits include 10,000 hikes, 192 MiB per web
			entry and 384 MiB in total before and after compression. Keep the original and try Back Up
			Selection for smaller groups.
		</p>
	{:else}
		<LibraryProblem problem={result.problem} />
	{/if}
{:else if result?.status === 'requested'}
	<p role="status">
		Backup download requested for {result.count}
		{result.count === 1 ? 'hike' : 'hikes'}. Check your downloads before clearing site data.
	</p>
	{#if result.remaining}
		<p role="status">
			Backup incomplete. {result.remaining.length} hikes still need a backup. Download each numbered ZIP
			and restore them separately.
		</p>
		<ActionButton {unavailable} onclick={() => void backups.next()}>Download Next ZIP</ActionButton>
	{/if}
{:else if result?.status === 'restored'}
	<p role="status">
		{result.android ? 'Android import' : 'Restore'} complete. {result.added} added. {result.kept
			.length} already saved. Local versions kept.
	</p>
	{#if result.moved.length}
		<p role="status">
			{result.moved.length === 1
				? 'One hike uses a different address'
				: String(result.moved.length) + ' hikes use different addresses'} in this browser.
		</p>
		<details>
			<summary>Changed addresses</summary>
			<ul>
				{#each result.moved as move (move.address)}<li>
						{move.title} · {move.previous} → {move.address}
					</li>{/each}
			</ul>
		</details>
	{/if}
	{#if result.kept.length}
		<details>
			<summary>Hikes kept as they were</summary>
			<ul>
				{#each result.kept as name, i (i)}<li>{name}</li>{/each}
			</ul>
		</details>
	{/if}
{/if}

<style>
	p,
	details {
		font: var(--text-subheadline);
		color: var(--secondary-label);
		overflow-wrap: anywhere;
	}

	summary {
		cursor: pointer;
		color: var(--accent);
		min-height: var(--tap-target);
	}
</style>
