<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { formatDay } from '#lib/general/formatting.ts';
	import { tick, untrack } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import LibraryProblem from './LibraryProblem.svelte';
	import type { LibraryHike, Problem, Version } from './hike-library.ts';
	import {
		publication,
		shareTextProblem,
		type ShareTextProblem,
		type Published,
		type Sharing
	} from './sharing.ts';
	const language = useLanguage();
	const t = $derived(language.text);
	let {
		sharing,
		hike,
		version,
		disabled
	}: { sharing: Sharing; hike: LibraryHike; version: Version; disabled: boolean } = $props();
	let open = $state(false);
	let credit = $state('');
	let notes = $state(false);
	let times = $state(false);
	let busy = $state(false);
	let links = $state.raw<Published[]>([]);
	let problem = $state<Problem | null>(null);
	const guidance = {
		title: 'linkTitleLimit',
		name: 'linkNameLimit',
		credit: 'linkCreditLimit',
		notes: 'linkNotesLimit',
		note: 'linkNoteLimit'
	} as const satisfies Record<ShareTextProblem, string>;
	type Limit = (typeof guidance)[ShareTextProblem] | 'linkSize';
	let message = $state<'linkStopping' | 'linkCreating' | Limit | 'linkStopped' | 'linkReady'>();
	let ready = $state('');
	let report = $state<HTMLParagraphElement>();
	let refresh = 0;
	const unavailable = $derived(disabled || busy);
	const unresolved = $derived(
		links.some((link) => link.state === 'pending' || link.state === 'stopping')
	);
	const hasTimes = $derived(
		hike.kind === 'walk' &&
			(hike.figures.durationSeconds !== null ||
				hike.figures.movingSeconds !== null ||
				hike.route.some((p) => p.seconds !== undefined))
	);
	async function load() {
		const request = ++refresh;
		const result = await sharing.links(hike.id);
		if (request !== refresh) return;
		links = result.ok ? result.value : [];
		if (!result.ok) problem = result.problem;
	}
	$effect(() => {
		if (!open) return;
		untrack(() => void load());
		return sharing.subscribe(() => void load());
	});
	function begin() {
		notes = false;
		times = false;
		credit = '';
		problem = null;
		message = undefined;
		links = [];
		ready = '';
		open = true;
	}
	async function submit(id?: string) {
		if (id !== undefined) return sharing.stop(hike.id, id);
		const choices = { notes, times, credit };
		const body = publication(hike, choices);
		if (body !== null) return sharing.publish(version, body);
		const field = shareTextProblem(hike, choices);
		const reason: Limit = field ? guidance[field] : 'linkSize';
		return reason;
	}
	async function change(id?: string) {
		if (unavailable || (!id && unresolved)) return;
		busy = true;
		problem = null;
		ready = '';
		message = id ? 'linkStopping' : 'linkCreating';
		const result = await submit(id);
		if (typeof result === 'string') message = result;
		else {
			if (!result.ok) problem = result.problem;
			else if (typeof result.value === 'string') ready = result.value;
			message = result.ok ? (id ? 'linkStopped' : 'linkReady') : undefined;
			await load();
		}
		busy = false;
		await tick();
		if (open) report?.focus();
	}
</script>

<ActionButton unavailable={disabled} onclick={begin}>{t.shareLink}</ActionButton>
<Dialog bind:open title={t.shareLink} message={t.sharePermission}>
	{#if open}
		<p>
			{fill(t.shareFields, { title: hike.title, date: formatDay(hike.date, language.locale) })}
			{language.count(t.sharePlaces, hike.places.length)}
		</p>
		{#if !!hike.notes || hike.places.some((p) => p.note)}<label>
				<input type="checkbox" bind:checked={notes} disabled={busy} />{t.includeNotes}
			</label>{/if}
		{#if hasTimes}<label>
				<input type="checkbox" bind:checked={times} disabled={busy} />{t.includeTimes}
			</label>{/if}
		<label>
			{t.creditName}<input type="text" autocomplete="off" bind:value={credit} readonly={busy} />
		</label>
		<p>
			{t.shareExcluded}
		</p>
		<p>
			{t.keepKey}
		</p>
		<ActionButton
			variant="prominent"
			unavailable={unavailable || unresolved}
			onclick={() => void change()}
		>
			{t.createLink}
		</ActionButton>
		<p tabindex="-1" role="status" bind:this={report}>{message ? t[message] : ''}</p>
		<LibraryProblem {problem} />
		{#each links.toSorted((a, b) => Number(b.id === ready) - Number(a.id === ready)) as link (link.id)}
			{@const url = sharing.url(link.id)}
			<section aria-label={fill(t.linkId, { id: link.id })}>
				{#if link.state === 'published'}
					<a href={url}>{url}</a>
					<img src={sharing.code(url)} alt={t.linkQr} />
				{:else}
					<p>
						{link.id} · {link.state === 'restored'
							? t.linkRestored
							: link.state === 'stopping'
								? t.linkPending
								: t.linkUnconfirmed}
					</p>
				{/if}
				<ActionButton variant="destructive" {unavailable} onclick={() => void change(link.id)}>
					{t.stopSharing}
				</ActionButton>
			</section>
		{/each}
		<ActionButton onclick={() => (open = false)}>{t.close}</ActionButton>
	{/if}
</Dialog>

<style>
	p,
	label,
	section {
		font: var(--text-subheadline);
		overflow-wrap: anywhere;
		min-width: 0;
	}

	label,
	section {
		display: block;
		min-height: var(--tap-target);
	}

	input[type='text'] {
		display: block;
		min-width: 0;
		width: 100%;
		min-height: var(--tap-target);
		font: var(--text-body);
	}

	a {
		color: var(--accent);
		text-decoration: underline;
	}

	img {
		display: block;
		margin: auto;
		max-width: 100%;
	}
</style>
