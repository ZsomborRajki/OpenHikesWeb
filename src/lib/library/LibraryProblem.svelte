<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { Problem } from './hike-library.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	let { problem }: { problem: Problem | null } = $props();
	const messages: Record<Problem, string> = $derived({
		withdrawal: t.libraryWithdrawal,
		passphrase: t.libraryPassphrase,
		blocked: t.libraryBlocked,
		full: t.libraryFull,
		conflict: t.libraryConflict,
		missing: t.libraryMissing,
		newer: t.libraryNewer,
		unreadable: t.libraryUnreadable,
		unavailable: t.libraryUnavailable,
		invalid: t.libraryInvalid
	});
</script>

{#if problem}<p role="alert">{messages[problem]}</p>{/if}

<style>
	p {
		color: var(--destructive);
		font: var(--text-subheadline);
	}
</style>
