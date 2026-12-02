<!-- What an address that is no link to a hike shows. -->
<script lang="ts">
	import Compass from '@lucide/svelte/icons/compass';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import EmptyState from '#lib/design/EmptyState.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';

	let { homeHref }: { homeHref: string } = $props();
</script>

<Screen>
	<ScreenHeader title="Page Not Found" />
	<EmptyState icon={Compass} title="Nothing Is at This Address">
		A link to a shared hike ends in 22 letters and digits. Check that the whole link was copied.
	</EmptyState>
	<ActionButton href={homeHref}>About Shared Hikes</ActionButton>
</Screen>
