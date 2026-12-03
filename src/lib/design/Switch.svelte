<!--
	A setting that is on or off, as iOS draws a toggle: its name at the start
	of the row and the switch at the end. To the browser and a screen reader it
	is a checkbox in the switch role, named by its label, so Space flips it.
-->
<script lang="ts">
	interface Props {
		label: string;
		on: boolean;
		onChange: (on: boolean) => void;
	}

	let { label, on, onChange }: Props = $props();
</script>

<label class="row">
	<span>{label}</span>
	<input
		type="checkbox"
		role="switch"
		checked={on}
		onchange={(event) => onChange(event.currentTarget.checked)}
	/>
</label>

<style>
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		min-height: var(--tap-target);
		padding: 0 var(--space-4);
		font: var(--text-body);
		cursor: pointer;
	}

	input {
		position: relative;
		flex: none;
		width: 51px;
		height: 31px;
		margin: 0;
		border-radius: 999px;
		background: var(--fill-pressed);
		cursor: pointer;
		transition: background-color var(--duration-quick) ease-out;
		appearance: none;
	}

	input::before {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 27px;
		height: 27px;
		border-radius: 50%;
		background: var(--switch-thumb);
		box-shadow: var(--control-thumb-shadow);
		content: '';
		transition: transform var(--duration-quick) var(--ease-spring);
	}

	/* The outline is unseen until a forced-colors mode drops the fill, and draws it to say which way it is. */
	input:checked {
		outline: 2px solid transparent;
		outline-offset: -2px;
		background: var(--accent);
	}

	input:checked::before {
		transform: translateX(20px);
	}

	/* After the rule above, whose outline is stronger than the page's focus ring: a switch that is on still shows it has the focus. */
	input:focus-visible {
		outline: 3px solid var(--accent);
		outline-offset: 2px;
	}
</style>
