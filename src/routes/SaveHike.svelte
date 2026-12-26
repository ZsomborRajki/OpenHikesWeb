<script lang="ts">
	import { resolve } from '$app/paths';
	import { tick, untrack } from 'svelte';
	import { useApp } from '#lib/app/app-context.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import LibraryProblem from '#lib/library/LibraryProblem.svelte';
	import { LibraryList } from '#lib/library/library-list.svelte.ts';
	import { matchCopy, type Candidate } from '#lib/library/new-hike.ts';

	let {
		candidate,
		label = 'Add to My Hikes',
		existingKey = null,
		waiting = ''
	}: {
		candidate: Candidate | null;
		label?: 'Add to My Hikes' | 'Save' | 'Save as a New Hike';
		existingKey?: string | null;
		waiting?: string;
	} = $props();
	const { library, makeCopy } = useApp();
	const list = new LibraryList(library);
	const copy = $derived(candidate ? makeCopy(candidate) : null);
	const key = $derived(copy?.id ?? existingKey);
	const address = $derived(key ? matchCopy(list.rows, key)?.address : undefined);
	const id = $props.id();
	const available = $derived(!!candidate || !!existingKey);
	let attempted = $state.raw<typeof copy>(null);
	$effect(() => {
		if (available) return untrack(() => list.watch());
	});
	$effect(() => {
		const current = copy;
		attempted = null;
		if (!current) return;
		const controller = new AbortController();
		void current.identify(controller.signal).then((joined) => {
			if (joined && !controller.signal.aborted) void list.refresh();
		});
		return () => controller.abort();
	});
	$effect.pre(() => {
		const link = address;
		if (document.activeElement?.id === id)
			void tick().then(() => {
				if (link === address) document.getElementById(id)?.focus({ preventScroll: true });
			});
	});
	async function save() {
		const current = copy;
		if (!current || current.busy) return;
		attempted = current;
		if (list.problem) await list.refresh();
		if (current !== copy || list.problem || address) return;
		await current.save();
		if (current === copy) await list.refresh();
	}
</script>

<div>
	{#if address}
		<ActionButton {id} href={resolve('/hikes/[address]', { address })}>
			Open in My Hikes
		</ActionButton>
	{:else}
		<ActionButton
			{id}
			unavailable={!copy || !list.ready || (!copy.id && !copy.problem) || copy.busy}
			onclick={() => void save()}
		>
			{label}
		</ActionButton>
	{/if}
	<p aria-live="polite">
		{#if address}Saved in My Hikes in this browser.{:else if copy?.busy}Saving in this browser…{:else if waiting}{waiting}{:else if candidate}My
			Hikes keeps a copy in this browser. Clearing site data removes it.{/if}
	</p>
	{#if copy && !address}<LibraryProblem
			problem={copy.problem ?? (attempted === copy ? list.problem : null)}
		/>{/if}
</div>

<style>
	div {
		display: grid;
		gap: var(--space-2);
		justify-items: start;
	}

	p {
		font: var(--text-footnote);
		color: var(--secondary-label);
	}

	p:empty {
		position: absolute;
	}
</style>
