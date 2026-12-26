<!--
	Edit Route checks the link on each visit. It opens the verified hike
	in the editor as far as the address's fragment had edited it, and the
	edit written back into the fragment, in place, after every change, as the
	maker keeps a trail: a reload, or the address sent on, opens the same
	edit, and Back leaves the editor. The address read is the one the browser
	shows (`page.shallow`), which Back and Forward bring the page back with.
	A fragment that cannot be read opens the hike as it was shared, says so,
	and is written out of the address. A hike that stops being shared while
	its editor is open, as the viewer finds on a visit, is put down.

	Another edit's link of the same hike opened in the same tab, by the
	address bar, a link or Back, changes only the fragment, and the screen
	stays. The browser says so with a hashchange, which a fragment written in
	place never fires: the edit the address holds then is opened, as on
	arrival.

	It is opened for one link, `id`, and read as it opens: another link is
	another editor (`+page.svelte`).
-->
<script lang="ts">
	import SavedLink from '../SavedLink.svelte';
	import SaveHike from '../../SaveHike.svelte';
	import { edited } from '#lib/library/save-copy.svelte.ts';
	import { shared } from '#lib/library/new-hike.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onDestroy, untrack } from 'svelte';
	import { useApp } from '#lib/app/app-context.ts';
	import type { EditLinkProblem } from '#lib/editor/edit-link.ts';
	import { editorMap, openingFrame } from '#lib/editor/editor-map-content.ts';
	import EditorScreen from '#lib/editor/EditorScreen.svelte';
	import HikeStatusScreen from '#lib/hikes/HikeStatusScreen.svelte';
	import type { SharedHike } from '#lib/hikes/share-document.ts';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		/** The link whose hike is edited, for as long as this editor is open. */
		id: string;
	}

	let { id }: Props = $props();

	const { createViewer, editor, scene, files } = useApp();
	const viewer = createViewer();

	// Read as the screen opens: the edit the address holds, opened once the hike is here.
	const shown = untrack(() => (page.shallow?.url ?? page.url).hash);
	let wanted = shown;
	const hike = $derived(viewer.state.status === 'shown' ? viewer.state.hike : null);
	const isOpen = $derived(
		hike !== null && editor.source?.kind === 'link' && editor.source.id === id
	);

	let linkProblem = $state<EditLinkProblem | null>(null);

	$effect(() => {
		void viewer.open(id);
		return () => viewer.leave();
	});

	// The hike opened in the editor once it is here, as the address had edited it.
	$effect(() => {
		if (hike === null) return;
		untrack(() => {
			openEdit(hike, wanted);
		});
	});

	function openEdit(of: SharedHike, fragment: string): void {
		const opened = editor.openHike(id, of, fragment);
		linkProblem = opened.ok ? null : opened.problem;
	}

	// The hike and its places as opened, framed once: the camera does not chase every cut.
	const frame = $derived(openingFrame(editor.line));

	$effect(() => {
		scene.show(isOpen ? editorMap(t, editor, frame) : EMPTY_MAP_CONTENT);
	});

	// The edit in the address, replacing the entry: no history entry a change.
	let written = shown.slice(1);
	$effect(() => {
		if (!isOpen) return;
		// An edit too long for an address is kept by none, rather than by an older one.
		const fragment = editor.fragment ?? '';
		if (fragment === written) return;
		written = fragment;
		const path = resolve('/[id=link]/edit', { id });
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the path is resolve()'s; a route with a parameter takes its fragment after
		void goto(fragment === '' ? path : `${path}#${fragment}`, { shallow: true, replace: true });
	});

	/** Another edit of this hike, opened in this tab: the address holds it now, and it is opened. */
	function openAddress({ newURL }: HashChangeEvent): void {
		if (newURL !== window.location.href) return;
		const { hash } = new URL(newURL);
		if (hash.slice(1) === written) return;
		reopen(hash);
	}

	function reopen(hash: string): void {
		written = hash.slice(1);
		wanted = hash;
		// A history navigation is a fresh visit, even with a request still pending.
		editor.close();
		viewer.leave();
		void viewer.open(id);
	}

	onDestroy(() => {
		editor.close();
	});
</script>

<svelte:window
	onpagehide={() => viewer.leave()}
	onpageshow={(event) => {
		// Restoring the document can jump back past the entry we left it on.
		if (event.persisted) reopen(window.location.hash);
	}}
	onhashchange={openAddress}
/>

{#if isOpen}
	<EditorScreen
		{editor}
		back={{ href: resolve('/[id=link]', { id }), label: editor.line?.title ?? t.hike }}
		{linkProblem}
		onSave={(file) => files.save(file)}
	>
		{#snippet saveCopy()}<SaveHike
				label="saveNew"
				candidate={hike ? edited(editor, shared(id, hike, null)) : null}
			/>{/snippet}
	</EditorScreen>
{:else if viewer.state.status === 'failed'}
	<HikeStatusScreen
		homeHref={resolve('/')}
		status={viewer.state.problem}
		onRetry={() => void viewer.open(id)}
	>
		<SavedLink linkId={id} />
	</HikeStatusScreen>
{:else}
	<HikeStatusScreen homeHref={resolve('/')} status="loading" onRetry={() => void viewer.open(id)} />
{/if}
