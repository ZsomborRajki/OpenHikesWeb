<!--
	A few choices side by side, one of them chosen, as iOS draws a segmented
	control. To the browser and a screen reader it is a group of radio
	buttons named by its label: Tab reaches the chosen one and moves past the
	rest, and the arrow keys move the choice, as they do in any radio group.

	The choices share one row equally while their labels fit in it. With the
	browser's text made large enough that they do not, they wrap to a second
	row rather than run past the panel's edge, where iOS would cut their
	labels short.
-->
<script lang="ts" generics="Value extends string">
	interface Option {
		readonly value: Value;
		readonly label: string;
	}

	interface Props {
		/** What is being chosen, shown over the choices and naming them. */
		label: string;
		options: readonly Option[];
		chosen: Value;
		onChoose: (value: Value) => void;
	}

	let { label, options, chosen, onChoose }: Props = $props();

	const id = $props.id();
</script>

<div class="field">
	<span class="label" id="{id}-label">{label}</span>
	<div class="segments" role="radiogroup" aria-labelledby="{id}-label">
		{#each options as option (option.value)}
			<label class="segment">
				<input
					type="radio"
					name={id}
					value={option.value}
					checked={option.value === chosen}
					onchange={() => onChoose(option.value)}
				/>
				<span>{option.label}</span>
			</label>
		{/each}
	</div>
</div>

<style>
	.field {
		display: grid;
		gap: var(--space-2);
	}

	.label {
		color: var(--secondary-label);
		font: var(--text-caption);
	}

	/*
	 * Rounded as much as a row of choices is high, so one row is a capsule,
	 * and rows that wrap are a rounded box whose corners follow the choices'.
	 */
	.segments {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
		padding: 2px;
		border-radius: max(calc(var(--tap-target) / 2), calc(0.5lh + 2px));
		background: var(--fill);
		font: var(--text-subheadline);
	}

	/* No narrower than its label, and as wide as the others where the row has room. */
	.segment {
		position: relative;
		display: grid;
		flex: 1 0 0;
		place-items: center;
		min-width: min-content;
		flex-basis: max-content;
		max-width: 100%;
		min-height: calc(var(--tap-target) - 4px);
		padding: 0 var(--space-3);
		border-radius: max(calc(var(--tap-target) / 2 - 2px), 0.5lh);
		font: var(--text-subheadline);
		cursor: pointer;
		transition:
			background-color var(--duration-quick) ease-out,
			box-shadow var(--duration-quick) ease-out;
	}

	/* The button itself, unseen over its segment: what is clicked, focused and read out. */
	input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	/*
	 * The outline is unseen until a forced-colors mode draws it in the
	 * system's own color, where the thumb's fill and shadow are dropped and
	 * would leave the choice marked by its weight alone.
	 */
	.segment:has(input:checked) {
		outline: 2px solid transparent;
		outline-offset: -2px;
		background: var(--control-thumb);
		box-shadow: var(--control-thumb-shadow);
		font-weight: 600;
	}

	.segment:has(input:focus-visible) {
		outline: 3px solid var(--accent);
		outline-offset: 2px;
	}
</style>
