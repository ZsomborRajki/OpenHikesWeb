<!--
	Edit a GPX File: a file chosen or dropped onto the page, opened in Edit
	Route. Nothing of it is in the address or anywhere else: the edit goes
	when the page does, and leaves as a GPX file.
-->
<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { plannerBack } from '../trails/list-return.ts';
	import { resolve } from '$app/paths';
	import { onDestroy } from 'svelte';
	import { useApp } from '#lib/app/app-context.ts';
	import { editorMap, openingFrame } from '#lib/editor/editor-map-content.ts';
	import GpxFileScreen from '#lib/editor/GpxFileScreen.svelte';
	import { OPENING_BOUNDS } from '#lib/map/framing.ts';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	const { editor, scene, files } = useApp();

	const isOpen = $derived(editor.source?.kind === 'file');
	// Each line opened framed once: the camera does not chase every cut.
	const frame = $derived(openingFrame(editor.line));

	$effect(() => {
		scene.show(
			isOpen ? editorMap(t, editor, frame) : { ...EMPTY_MAP_CONTENT, frame: OPENING_BOUNDS }
		);
	});

	onDestroy(() => {
		editor.close();
	});
	const back = plannerBack(resolve('/edit'));
</script>

<GpxFileScreen {editor} {back} onSave={(file) => files.save(file)} />
