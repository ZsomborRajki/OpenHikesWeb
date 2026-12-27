<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import type { Media } from './media.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	let { media, retry, label }: { media: Media; retry: () => void; label: string } = $props();
	let waiting = $state(false);
	$effect(() => {
		let timer: ReturnType<typeof setTimeout>;
		function check() {
			const remaining = media.wait();
			waiting = remaining > 0;
			if (waiting) timer = setTimeout(check, Math.min(remaining, 2147483647));
		}
		check();
		return () => clearTimeout(timer);
	});
</script>

<ActionButton unavailable={waiting} onclick={retry}>
	{waiting ? t.tryLater : label}
</ActionButton>
