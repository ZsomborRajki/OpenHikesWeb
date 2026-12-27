<script lang="ts">
	import LinkedText from '#lib/design/LinkedText.svelte';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import { formatDateTime, formatPercent, formatWeekday } from '#lib/general/formatting.ts';
	import type { RoutePoint } from './route.ts';
	import {
		conditionName,
		validUntil,
		forecastPoint,
		localDay,
		type Weather,
		type ReadWeather
	} from './weather.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	const units = useUnits();

	let { route, readWeather }: { route: readonly RoutePoint[]; readWeather: ReadWeather } = $props();
	let weather = $state.raw<Weather | null>(null);
	let now = $state(0);
	let elapsed = () => 0;
	const heading = $props.id();

	$effect(() => {
		const at = forecastPoint(route);
		weather = null;
		if (!at) return;
		const request = new AbortController();
		// Absolute wall time may be wrong. Monotonic time resists clock edits,
		// while wall deltas cover sleep on platforms where the timer pauses.
		const start = performance.now();
		const wall = Date.now();
		elapsed = () => Math.max(performance.now() - start, Date.now() - wall);
		void readWeather(at, request.signal).then((result) => {
			if (request.signal.aborted) return;
			if (!result) return;
			now = result.served + elapsed();
			weather = result;
		});
		return () => request.abort();
	});

	// An open tab cannot keep an expired warning alive. Never poll for
	// updates in the background or when a page returns from history.
	$effect(() => {
		if (!weather || weather.issued + 1800000 <= now) return;
		const deadlines = [weather.issued + 1800000, weather.checked + 300000];
		if (typeof weather.warnings !== 'string')
			deadlines.push(...weather.warnings.map((w) => validUntil(w)));
		const next = Math.min(...deadlines.filter((time) => time > now), now + 60000);
		const served = weather.served;
		const tick = () => {
			now = Math.max(now, served + elapsed());
		};
		const timer = setTimeout(tick, next - now);
		document.addEventListener('visibilitychange', tick);
		window.addEventListener('pageshow', tick);
		return () => {
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', tick);
			window.removeEventListener('pageshow', tick);
		};
	});
</script>

{#if weather?.days[0] && weather.issued + 1800000 > now && weather.days[0].day === localDay(weather.zone, now)}
	{const today = $derived(weather.days[0])}
	<section aria-labelledby={heading}>
		<h2 id={heading}>{t.weather}</h2>
		<p>{fill(t.weatherZone, { zone: weather.zone })}</p>
		<p>
			<LinkedText text={t.forecastCredit}>
				{#snippet source()}<a href="https://open-meteo.com/">
						Open-Meteo
					</a>{/snippet}{#snippet license()}<a href="https://creativecommons.org/licenses/by/4.0/">
						CC BY 4.0
					</a>{/snippet}
			</LinkedText>
		</p>
		{#if weather.warnings === 'outside'}
			<p>{t.alertsOutside}</p>
		{:else if weather.warnings === 'unavailable'}
			<p>{t.alertsFailed}</p>
		{:else}
			<p>
				<a href="https://www.weather.gov/">U.S. National Weather Service</a> · {fill(t.checked, {
					time: formatDateTime(new Date(weather.checked), units.locale, weather.zone)
				})}
			</p>
			{#if now >= weather.checked + 300000 || weather.warnings.some((w) => validUntil(w) <= now)}
				<p>{t.reloadAlerts}</p>
			{:else if weather.warnings.length === 0}
				<p>{t.noAlerts}</p>
			{/if}
			{#if now < weather.checked + 300000}
				{#each weather.warnings.filter((w) => validUntil(w) > now) as warning, i (i)}
					<article>
						<h3>{warning.headline}</h3>
						<p>{warning.issuer}</p>
						{#if warning.ends}<p>
								{fill(t.hazardEnds, {
									time: formatDateTime(new Date(warning.ends), units.locale, weather.zone)
								})}
							</p>{/if}
						<p>
							{fill(t.expires, {
								time: formatDateTime(new Date(warning.expires), units.locale, weather.zone)
							})}
						</p>
						<p>{warning.area}</p>
						<p>{warning.description}</p>
						{#if warning.instruction}<p>{warning.instruction}</p>{/if}
					</article>
				{/each}
			{/if}
		{/if}
		<p>{t.checkWarnings}</p>
		<h3>{t.today} · {conditionName(t, today.condition)}</h3>
		<p>
			{fill(t.temperatureRange, {
				low: units.format.temperature(today.low),
				high: units.format.temperature(today.high)
			})} · {fill(t.peakWind, { wind: units.format.wind(today.wind) })}
		</p>
		<p>
			{fill(t.sunTimes, {
				rise: today.sunrise ?? t.unavailable,
				set: today.sunset ?? t.unavailable
			})}
		</p>
		<details>
			<summary>{t.hourlyForecast}</summary>
			{#if weather.hours[0]?.time !== '00:00'}<p>{t.earlierUnavailable}</p>{/if}
			<GroupedList>
				{#each weather.hours as hour, i (i)}
					<li>
						<strong>{hour.time} · {conditionName(t, hour.condition)}</strong>
						<span>
							{units.format.temperature(hour.temperature)} · {fill(t.wind, {
								wind: units.format.wind(hour.wind)
							})}
						</span>
						{#if hour.chance !== null}<span>
								{fill(t.precipitation, { chance: formatPercent(hour.chance / 100, units.locale) })}
							</span>{/if}
					</li>
				{/each}
			</GroupedList>
		</details>
		<details>
			<summary>{t.weeklyForecast}</summary>
			<GroupedList>
				{#each weather.days as day (day.day)}
					<li>
						<strong>
							{formatWeekday(day.day, units.locale)} · {conditionName(t, day.condition)}
						</strong>
						<span>
							{fill(t.temperatureRange, {
								low: units.format.temperature(day.low),
								high: units.format.temperature(day.high)
							})}
						</span>
						<span>{fill(t.peakWind, { wind: units.format.wind(day.wind) })}</span>
						<span>
							{fill(t.sunTimes, {
								rise: day.sunrise ?? t.unavailable,
								set: day.sunset ?? t.unavailable
							})}
						</span>
					</li>
				{/each}
			</GroupedList>
		</details>
	</section>
{/if}

<style>
	section,
	article,
	li {
		display: grid;
		gap: var(--space-2);
		overflow-wrap: anywhere;
		font: var(--text-subheadline);
	}

	article,
	li {
		padding: var(--space-3);
		gap: var(--space-1);
	}

	article {
		background: var(--group);
		border-radius: var(--radius-group);
		white-space: pre-line;
	}

	h2 {
		font: var(--text-headline);
	}

	h3,
	strong,
	summary {
		font: var(--text-subheadline-strong);
	}

	summary {
		cursor: pointer;
		padding-block: var(--space-3);
	}

	a,
	summary {
		color: var(--accent);
		text-decoration: underline;
	}
</style>
