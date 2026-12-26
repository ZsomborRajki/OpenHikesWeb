<!-- What an address that is no link to a hike shows. -->
<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import Compass from '@lucide/svelte/icons/compass';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import EmptyState from '#lib/design/EmptyState.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	let { homeHref }: { homeHref: string } = $props();
</script>

<Screen>
	<ScreenHeader title={t.pageNotFound} />
	<EmptyState icon={Compass} title={t.badAddress}>
		{t.badAddressHint}
	</EmptyState>
	<ActionButton href={homeHref}>{t.trails}</ActionButton>
</Screen>
