<script lang="ts">
	import type { Problem } from './hike-library.ts';
	let { problem }: { problem: Problem | null } = $props();
	const messages: Record<Problem, string> = {
		blocked: 'Close other OpenHikes tabs and try again.',
		full: 'There’s too little space to save. Free some space on this device and try again.',
		conflict: 'Another tab changed My Hikes. Reopen the hike or select the hikes again.',
		missing: 'This hike isn’t in this browser anymore. Check My Hikes.',
		newer: 'This library needs a newer version of OpenHikes. Reload the page.',
		unreadable: 'This browser couldn’t read the library. Keep your site data and try again.',
		unavailable:
			'The browser couldn’t finish this action. Check storage and download permissions and try again.',
		invalid: 'The hike couldn’t be saved. Check the name and route and try again.'
	};
</script>

{#if problem}<p role="alert">{messages[problem]}</p>{/if}

<style>
	p {
		color: var(--destructive);
		font: var(--text-subheadline);
	}
</style>
