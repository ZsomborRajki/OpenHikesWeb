<!--
	What to do with the trail drawn: download it as a GPX file, the one way a
	trail made here reaches the app, or throw it away and start over.

	Download asks for a name first, as the app's Save does ("Name Your
	Trail"), its field showing the name the file gets if it is left blank.
	Start Over asks before it takes every stop away, because nothing brings
	them back.
-->
<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import Eraser from '@lucide/svelte/icons/eraser';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import Dialog from '#lib/design/Dialog.svelte';

	interface Props {
		/** Whether there is a line to download: two stops at least. */
		canDownload: boolean;
		/** Whether there is anything to throw away. */
		canStartOver: boolean;
		/** The name the file gets when it is given none, worked out as the dialog opens. */
		defaultTitle: () => string;
		onDownload: (title: string) => void;
		onStartOver: () => void;
	}

	let { canDownload, canStartOver, defaultTitle, onDownload, onStartOver }: Props = $props();

	let naming = $state(false);
	let confirming = $state(false);
	let title = $state('');
	let placeholder = $state('');

	function askForName(): void {
		title = '';
		placeholder = defaultTitle();
		naming = true;
	}

	function download(event: SubmitEvent): void {
		event.preventDefault();
		naming = false;
		onDownload(title);
	}

	function startOver(): void {
		confirming = false;
		onStartOver();
	}
</script>

<div class="actions">
	<ActionRow>
		<ActionButton variant="prominent" icon={Download} disabled={!canDownload} onclick={askForName}>
			Download GPX
		</ActionButton>
		<ActionButton
			variant="destructive"
			icon={Eraser}
			disabled={!canStartOver}
			onclick={() => (confirming = true)}
		>
			Start Over
		</ActionButton>
	</ActionRow>
	<p class="footnote">Open the file with OpenHikes on an iPhone, and the trail is there to walk.</p>
</div>

<Dialog
	bind:open={naming}
	title="Name Your Trail"
	message="Give this trail a name, or leave it blank to keep the default."
>
	<form onsubmit={download}>
		<input type="text" aria-label="Name" maxlength={128} {placeholder} bind:value={title} />
		<div class="choices">
			<ActionButton onclick={() => (naming = false)}>Cancel</ActionButton>
			<ActionButton variant="prominent" submit>Download</ActionButton>
		</div>
	</form>
</Dialog>

<Dialog
	bind:open={confirming}
	title="Start Over?"
	message="Every stop is taken away, and the page’s address forgets the trail. This can’t be undone."
>
	<div class="choices">
		<ActionButton onclick={() => (confirming = false)}>Keep Drawing</ActionButton>
		<ActionButton variant="destructive" onclick={startOver}>Start Over</ActionButton>
	</div>
</Dialog>

<style>
	.actions {
		display: grid;
		gap: var(--space-2);
	}

	.footnote {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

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
