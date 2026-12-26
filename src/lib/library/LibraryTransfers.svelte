<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { tick } from 'svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import LibraryProblem from './LibraryProblem.svelte';
	import type { Part } from './backup/backup.ts';
	import type { Backups } from './backup/backups.svelte.ts';
	import type { Refusal } from './import-file.ts';
	import type { ImportGpx } from './import-gpx.svelte.ts';
	const language = useLanguage();
	const t = $derived(language.text);
	const hintId = $props.id();
	let {
		passphrase = $bindable(),
		importer,
		backups,
		count,
		blocked
	}: {
		passphrase: string;
		importer: ImportGpx;
		backups: Backups;
		count: number;
		blocked: boolean;
	} = $props();
	let picker: HTMLInputElement;
	let folder: HTMLInputElement;
	let restore: HTMLInputElement;
	let backupReport = $state<HTMLParagraphElement>();
	let report = $state<HTMLParagraphElement>();
	const unavailable = $derived(blocked || importer.busy || backups.busy);
	const result = $derived(backups.result);
	const reasons: Record<Refusal['problem'], string> = $derived({
		unreadable: t.refusedUnreadable,
		notGpx: t.refusedNotGpx,
		tooShort: t.refusedTooShort,
		noTrack: t.refusedNoTrack,
		tooLarge: t.refusedTooLarge,
		conflict: t.refusedConflict,
		file: t.refusedFile,
		withdrawal: t.libraryWithdrawal,
		passphrase: t.libraryPassphrase,
		blocked: t.refusedBlocked,
		full: t.refusedFull,
		unavailable: t.refusedUnavailable,
		missing: t.refusedMissing,
		newer: t.refusedNewer,
		invalid: t.refusedInvalid
	});
	$effect.pre(() => {
		if (
			result?.status === 'requested' &&
			!result.remaining &&
			document.activeElement?.id === 'next-zip'
		)
			void tick().then(() => backupReport?.focus());
		if (importer.refused && document.activeElement?.id === 'stop-import')
			void tick().then(() => report?.focus());
	});
	async function start(input: File[] | DataTransfer) {
		if (unavailable) return;
		await importer.start(input, t);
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
	const number = (n: number) => n.toLocaleString(language.locale);
	const checked = $derived(
		language.count(t.checkedFiles, importer.total, { done: number(importer.done) })
	);
	function failureName({ name, track }: Refusal) {
		if (name === null) return t.unnamedFile;
		if (name === undefined) return t.unnamedFolder;
		return track === undefined ? name : fill(t.importTrack, { name, number: number(track + 1) });
	}
	function range(part: Part, count: number) {
		return {
			set: part.set,
			part: number(part.number),
			first: number(part.first),
			last: number(part.first + count - 1),
			total: number(part.total)
		};
	}
</script>

<svelte:window ondragover={drop} ondrop={drop} />
<input
	hidden
	type="file"
	multiple
	accept=".gpx,application/gpx+xml"
	aria-label={t.gpxFiles}
	bind:this={picker}
	onchange={() => choose(picker)}
/>
<input
	hidden
	type="file"
	multiple
	webkitdirectory
	aria-label={t.gpxFolder}
	bind:this={folder}
	onchange={() => choose(folder)}
/>
<input
	hidden
	type="file"
	accept=".zip,application/zip"
	aria-label={t.backupZip}
	bind:this={restore}
	onchange={() => {
		const file = restore.files?.[0];
		if (file && !unavailable) void backups.start(language, file, passphrase);
		restore.value = '';
	}}
/>
<ActionRow>
	<ActionButton {unavailable} onclick={() => picker.click()}>{t.importFiles}</ActionButton>
	<ActionButton {unavailable} onclick={() => folder.click()}>{t.chooseFolder}</ActionButton>
</ActionRow>
<p>
	{t.dropHint}
</p>
<p tabindex="-1" role="status" bind:this={report}>
	{#if importer.busy}
		{#if importer.total}{language.count(t.importedHikes, importer.added)}
			{checked}{:else}{t.readingFolder}{/if}
	{:else if importer.refused}
		{importer.stopped ? t.importStopped : t.importComplete}
		{language.count(t.addedCount, importer.added)}
		{language.count(t.skippedCount, importer.refused.length)}
		{checked}
	{/if}
</p>
{#if importer.busy}
	<ActionButton id="stop-import" unavailable={importer.stopping} onclick={() => importer.stop()}>
		{importer.stopping ? t.stopping : t.stopImport}
	</ActionButton>
{:else if importer.refused}
	{#if importer.refused.length}
		<details>
			<summary>{t.skippedFiles}</summary>
			<ul>
				{#each importer.refused as failure, i (i)}
					<li>{failureName(failure)} — {reasons[failure.problem]}</li>
				{/each}
			</ul>
		</details>
	{/if}
{/if}
{#if count >= 10}<p>
		<strong>{language.count(t.localHikes, count)}</strong>
		{t.backupHint}
	</p>{/if}
<p>
	{t.backupPrivate}
</p>
<label>
	{t.backupLockLabel}<input
		type="password"
		aria-describedby={hintId}
		autocomplete="off"
		bind:value={passphrase}
		readonly={unavailable}
	/>
</label>
<p id={hintId}>
	{t.backupLockHint}
</p>
<ActionRow>
	<ActionButton
		unavailable={unavailable || !count}
		onclick={() => void backups.start(language, null, passphrase)}
	>
		{t.backupAll}
	</ActionButton>
	<ActionButton {unavailable} onclick={() => restore.click()}>{t.restore}</ActionButton>
</ActionRow>
<p>
	{t.androidHint}
</p>
{#if backups.busy}
	<p role="status">{t.backupBusy}</p>
{/if}
{#if result?.status === 'failed'}
	{#if result.problem === 'damaged'}
		<p role="alert">
			{t.backupDamaged}
		</p>
	{:else if result.problem === 'large'}
		<p role="alert">
			{t.backupLarge}
		</p>
	{:else}
		<LibraryProblem problem={result.problem} />
	{/if}
{:else if result?.status === 'requested'}
	<p role="status" tabindex="-1" bind:this={backupReport}>
		{#if result.part}{fill(t.backupRange, range(result.part, result.count))}{/if}
		{language.count(t.backupRequested, result.count)}
		{t.checkDownloads}
	</p>
	{#if result.remaining}
		<p role="status">
			{language.count(t.backupRemaining, result.remaining.length)}
			{t.restoreEach}
		</p>
		{#if result.failure === 'conflict'}
			<p role="alert">
				{t.backupConflict}
			</p>
		{:else if result.failure === 'passphrase'}
			<p role="alert">
				{t.backupProtected}
			</p>
		{:else if result.failure}
			<p role="alert">
				{t.backupFailed}
			</p>
		{/if}
		<ActionButton
			id="next-zip"
			unavailable={unavailable || result.failure === 'conflict'}
			onclick={() => void backups.next(language, passphrase)}
		>
			{t.nextZip}
		</ActionButton>
	{/if}
{:else if result?.status === 'restored'}
	<p role="status">
		{#if result.part}
			{fill(t.restoreRange, range(result.part, result.added + result.kept.length))}
		{:else}
			{result.android ? t.androidComplete : t.restoreComplete}
		{/if}
		{language.count(t.addedCount, result.added)}
		{language.count(t.keptCount, result.kept.length)}
		{t.localVersions}
	</p>
	{#if result.moved.length}
		<p role="status">
			{language.count(t.movedCount, result.moved.length)}
		</p>
		<details>
			<summary>{t.changedAddresses}</summary>
			<ul>
				{#each result.moved as move (move.address)}<li>
						{move.title} · {move.previous} → {move.address}
					</li>{/each}
			</ul>
		</details>
	{/if}
	{#if result.kept.length}
		<details>
			<summary>{t.keptHikes}</summary>
			<ul>
				{#each result.kept as name, i (i)}<li>{name}</li>{/each}
			</ul>
		</details>
	{/if}
{/if}

<style>
	label,
	input {
		display: block;
		min-width: 0;
		width: 100%;
		min-height: var(--tap-target);
		font: var(--text-body);
	}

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
