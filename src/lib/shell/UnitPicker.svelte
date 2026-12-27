<script lang="ts">
	import Languages from '@lucide/svelte/icons/languages';
	import { fill, LANGUAGES } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();
	const roads = $derived({ metric: t.metricShort, us: t.usShort, uk: t.ukShort });
	const temperatures = $derived({ fahrenheit: t.fahrenheitShort, celsius: t.celsiusShort });
	let details: HTMLDetailsElement;
	let picker: HTMLSelectElement;
	function retry(choice: string) {
		details.open = true;
		picker.focus();
		void language.choose(choice);
	}
</script>

<details>
	<summary>{t.units} · {roads[units.format.road]} · {temperatures[units.format.degrees]}</summary>
	<label>
		{t.unitLabel}
		<select
			value={units.distance}
			onchange={(event) => units.chooseDistance(event.currentTarget.value)}
		>
			<option value="auto">{fill(t.automaticChoice, { value: roads[units.defaults.road] })}</option>
			<option value="metric">{t.metric}</option>
			<option value="us">{t.usUnits}</option>
			<option value="uk">{t.ukUnits}</option>
		</select>
	</label>
	<label>
		{t.temperature}
		<select
			value={units.temperature}
			onchange={(event) => units.chooseTemperature(event.currentTarget.value)}
		>
			<option value="auto">
				{fill(t.automaticChoice, { value: temperatures[units.defaults.temperature] })}
			</option>
			<option value="celsius">{t.celsius}</option>
			<option value="fahrenheit">{t.fahrenheit}</option>
		</select>
	</label>
	<p>{t.reloadUnits}</p>
</details>

<details class="language" bind:this={details}>
	<summary>
		<Languages aria-hidden="true" size={16} />
		{t.language} · {LANGUAGES[language.language]}
	</summary>
	<label>
		{t.language}
		<select
			bind:this={picker}
			value={language.choice}
			aria-busy={language.pending}
			onchange={(e) => void language.choose(e.currentTarget.value)}
		>
			<option value="auto">
				{fill(t.automaticChoice, { value: LANGUAGES[language.browser] })}
			</option>
			{#each Object.entries(LANGUAGES) as [code, name] (code)}
				<option lang={code} value={code}>{name}</option>
			{/each}
		</select>
	</label>
	<p>{t.reloadLanguage}</p>
</details>
{#if language.failed}
	{const choice = $derived(language.failed)}
	<p role="alert">
		{t.languageFailed}
		<button type="button" onclick={() => retry(choice)}>{t.tryAgain}</button>
	</p>
{/if}

<style>
	button {
		color: var(--accent);
		min-height: var(--tap-target);
	}

	.language :global(svg) {
		vertical-align: middle;
	}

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
