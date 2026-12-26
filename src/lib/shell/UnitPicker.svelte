<script lang="ts">
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	const units = useUnits();
	const roads = { metric: 'km, m', us: 'mi, ft', uk: 'mi, yd, ft' };
	const temperatures = { fahrenheit: '°F', celsius: '°C' };
</script>

<details>
	<summary>Units · {roads[units.format.road]} · {temperatures[units.format.degrees]}</summary>
	<label>
		Distance, elevation, speed and wind
		<select
			value={units.distance}
			onchange={(event) => units.chooseDistance(event.currentTarget.value)}
		>
			<option value="auto">Automatic ({roads[units.defaults.road]})</option>
			<option value="metric">Kilometers and meters</option>
			<option value="us">Miles and feet</option>
			<option value="uk">Miles, yards and feet</option>
		</select>
	</label>
	<label>
		Temperature
		<select
			value={units.temperature}
			onchange={(event) => units.chooseTemperature(event.currentTarget.value)}
		>
			<option value="auto">Automatic ({temperatures[units.defaults.temperature]})</option>
			<option value="celsius">Celsius</option>
			<option value="fahrenheit">Fahrenheit</option>
		</select>
	</label>
	<p>Reloading the page restores your browser’s units.</p>
</details>

<style>
	details {
		margin-top: var(--space-4);
		padding-inline: var(--space-3);
		background: var(--group);
		border-radius: var(--radius-control);
	}

	summary {
		padding-block: var(--space-3);
		cursor: pointer;
		color: var(--accent);
		font: var(--text-headline);
	}

	label {
		display: grid;
		gap: var(--space-1);
		font: var(--text-subheadline-strong);
	}

	select {
		font: var(--text-body);
		color: var(--label);
		background: var(--fill);
		border: var(--map-rule) solid var(--secondary-label);
		border-radius: var(--radius-control);
		min-width: 0;
		width: 100%;
		min-height: var(--tap-target);
		margin-bottom: var(--space-3);
		padding-inline: var(--space-2);
	}

	p {
		font: var(--text-subheadline);
		color: var(--secondary-label);
		padding-bottom: var(--space-3);
	}
</style>
