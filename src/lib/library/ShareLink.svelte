<script lang="ts">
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
	let message = $state('');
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
		message = '';
		links = [];
		ready = '';
		open = true;
	}
	const guidance: Record<ShareTextProblem, string> = {
		title: 'Shorten or retype the hike title with Rename, then try again.',
		name: 'A place name won’t fit. Download the GPX file, shorten the name, import the file again and share the new copy.',
		credit: 'Shorten or retype the credit name, or leave it blank. Some emoji take more space.',
		notes: 'Shorten or retype the hike notes, or leave notes out.',
		note: 'A place note won’t fit. Leave notes out, or shorten the note in a GPX file, import it and share the new copy.'
	};
	async function submit(id?: string) {
		if (id !== undefined) return sharing.stop(hike.id, id);
		const choices = { notes, times, credit };
		const body = publication(hike, choices);
		if (body !== null) return sharing.publish(version, body);
		const field = shareTextProblem(hike, choices);
		return field
			? guidance[field]
			: 'This link won’t fit. Check the route, use up to 500 places or try leaving notes out.';
	}
	async function change(id?: string) {
		if (unavailable || (!id && unresolved)) return;
		busy = true;
		problem = null;
		ready = '';
		message = id ? 'Stopping sharing…' : 'Creating link…';
		const result = await submit(id);
		if (typeof result === 'string') message = result;
		else {
			if (!result.ok) problem = result.problem;
			else if (typeof result.value === 'string') ready = result.value;
			message = result.ok
				? id
					? 'Link stopped. Cached copies may work for five more minutes.'
					: 'Link ready.'
				: '';
			await load();
		}
		busy = false;
		await tick();
		if (open) report?.focus();
	}
</script>

<ActionButton unavailable={disabled} onclick={begin}>Share Link</ActionButton>
<Dialog
	bind:open
	title="Share Link"
	message="Anyone with the link can see and download this copy. Share only what you have permission to publish."
>
	{#if open}
		<p>
			OpenHikes stores on Cloudflare “{hike.title}”, its date ({hike.date}), type, whether OpenHikes
			recorded it, color, route with breaks and available heights, distance and elevation figures,
			walking estimate and {hike.places.length} saved places with names, kinds and coordinates. Long routes
			may use fewer points.
		</p>
		{#if !!hike.notes || hike.places.some((p) => p.note)}<label>
				<input type="checkbox" bind:checked={notes} disabled={busy} />Include hike and place notes
			</label>{/if}
		{#if hasTimes}<label>
				<input type="checkbox" bind:checked={times} disabled={busy} />Include available elapsed and
				moving times and relative point times
			</label>{/if}
		<label>
			Credit name (optional, up to 64 characters and 256 UTF-8 bytes)<input
				type="text"
				autocomplete="off"
				bind:value={credit}
				readonly={busy}
			/>
		</label>
		<p>
			No start time, original track, source or photos. Each new link leaves earlier copies
			unchanged.
		</p>
		<p>
			Keep this library or a backup with its passphrase. Without the private key you can’t stop the
			link. Deleting the hike stops all its links permanently, even if you undo.
		</p>
		<ActionButton
			variant="prominent"
			unavailable={unavailable || unresolved}
			onclick={() => void change()}
		>
			Create Link
		</ActionButton>
		<p tabindex="-1" role="status" bind:this={report}>{message}</p>
		<LibraryProblem {problem} />
		{#each links.toSorted((a, b) => Number(b.id === ready) - Number(a.id === ready)) as link (link.id)}
			{@const url = sharing.url(link.id)}
			<section aria-label={'Link ' + link.id}>
				{#if link.state === 'published'}
					<a href={url}>{url}</a>
					<img src={sharing.code(url)} alt="QR code for this hike link" />
				{:else}
					<p>
						{link.id} · {link.state === 'restored'
							? 'Restored key. Link status unknown.'
							: link.state === 'stopping'
								? 'Withdrawal pending. Retry Stop Sharing.'
								: 'Publication unconfirmed. Stop this link before trying again.'}
					</p>
				{/if}
				<ActionButton variant="destructive" {unavailable} onclick={() => void change(link.id)}>
					Stop Sharing
				</ActionButton>
			</section>
		{/each}
		<ActionButton onclick={() => (open = false)}>Close</ActionButton>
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
