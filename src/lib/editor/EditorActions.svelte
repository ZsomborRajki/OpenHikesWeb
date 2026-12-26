<!--
	What to do with the edit: download the edited line as a GPX file, the web's
	Save, or start over, the web's Revert to Original (RouteTrimView.swift).

	Download asks for a name first, as the trail maker's does, its field
	showing the name the file gets if it is left blank: the line's own. Start
	Over asks before it drops every change, as the app asks before a revert,
	because nothing brings them back; it never touches the hike that was
	shared, or the file.
-->
<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import Dialog from '#lib/design/Dialog.svelte';

	interface Props {
		/** Whether there is any change to drop. */
		canStartOver: boolean;
		/** The name the file gets when it is given none. */
		title: string;
		/** What the edit was opened from, which Start Over gives back. */
		source: 'link' | 'file' | 'trail';
		onDownload: (title: string) => void;
		onStartOver: () => void;
	}

	let { canStartOver, title, source, onDownload, onStartOver }: Props = $props();

	let naming = $state(false);
	let confirming = $state(false);
	let name = $state('');

	function askForName(): void {
		name = '';
		naming = true;
	}

	function download(event: SubmitEvent): void {
		event.preventDefault();
		naming = false;
		onDownload(name);
	}

	function startOver(): void {
		confirming = false;
		onStartOver();
	}
</script>

<ActionRow>
	<ActionButton variant="prominent" icon={Download} onclick={askForName}>Download GPX</ActionButton>
	<ActionButton
		variant="destructive"
		icon={RotateCcw}
		unavailable={!canStartOver}
		onclick={() => (confirming = true)}
	>
		Start Over
	</ActionButton>
</ActionRow>

<Dialog
	bind:open={naming}
	title="Name Your Route"
	message="Give the edited route a name, or leave it blank to keep its own."
>
	<form onsubmit={download}>
		<input type="text" aria-label="Name" maxlength={128} placeholder={title} bind:value={name} />
		<div class="choices">
			<ActionButton onclick={() => (naming = false)}>Cancel</ActionButton>
			<ActionButton variant="prominent" submit>Download</ActionButton>
		</div>
	</form>
</Dialog>

<Dialog
	bind:open={confirming}
	title="Start Over?"
	message={source === 'trail'
		? 'Everything cut off or changed comes back, and the route follows the original waymarked trail.'
		: source === 'link'
			? 'Everything cut off or changed comes back, and the route is as it was shared. The shared hike itself is never changed.'
			: 'Everything cut off or changed comes back, and the route is as it was in the file. The file itself is never changed.'}
>
	<div class="choices">
		<ActionButton onclick={() => (confirming = false)}>Keep Editing</ActionButton>
		<ActionButton variant="destructive" onclick={startOver}>Start Over</ActionButton>
	</div>
</Dialog>

<style>
	form {
		display: grid;
		gap: var(--space-3);
	}

	input {
		min-height: var(--tap-target);
		padding: 0 var(--space-3);
		border: 0.5px solid var(--separator);
		border-radius: var(--radius-control);
		background: var(--group);
		font: var(--text-body);
	}

	input::placeholder {
		color: var(--secondary-label);
	}

	.choices {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}
</style>
