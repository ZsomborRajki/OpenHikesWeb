<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { resolve } from '$app/paths';
	import { useApp } from '#lib/app/app-context.ts';
	import { LibraryList } from '#lib/library/library-list.svelte.ts';
	import { matchCopy, originalKey } from '#lib/library/new-hike.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	let { linkId }: { linkId: string } = $props();
	const list = new LibraryList(useApp().library);
	$effect(() => list.watch());
	const key = $derived(originalKey({ kind: 'link', linkId }));
	const row = $derived(!list.problem && key ? matchCopy(list.rows, key) : null);
</script>

{#if row}<ActionButton href={resolve('/hikes/[address]', { address: row.address })}>
		{t.openHike}
	</ActionButton>{/if}
