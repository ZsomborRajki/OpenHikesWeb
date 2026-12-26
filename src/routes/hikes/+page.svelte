<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { useApp } from '#lib/app/app-context.ts';
	import { libraryMap } from '#lib/library/library-map.ts';
	import { LibraryList } from '#lib/library/library-list.svelte.ts';
	import LibraryScreen from '#lib/library/LibraryScreen.svelte';
	const { library, actions, scene, importer, backups } = useApp();
	const list = new LibraryList(library);
	$effect(() => {
		if (!importer.busy && !backups.busy) return list.watch();
	});
	$effect(() => {
		scene.show(
			libraryMap(list.rows, (address) => void goto(resolve('/hikes/[address]', { address })))
		);
	});
</script>

<LibraryScreen
	{list}
	{actions}
	{importer}
	{backups}
	home={resolve('/')}
	edit={resolve('/edit')}
	trails={resolve('/trails')}
	make={resolve('/make')}
	href={(address) => resolve('/hikes/[address]', { address })}
/>
