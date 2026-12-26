<script lang="ts">
	import GroupedList from '#lib/design/GroupedList.svelte';
	import {
		formatDateTime,
		formatPercent,
		formatTemperature,
		formatWeekday,
		formatWind
	} from '#lib/general/formatting.ts';
	import type { RoutePoint } from './route.ts';
	import { forecastPoint, localDay, type Weather, type ReadWeather } from './weather.ts';

	let { route, readWeather }: { route: readonly RoutePoint[]; readWeather: ReadWeather } = $props();
	let weather = $state.raw<Weather | null>(null);
	let now = $state(0);
	const heading = $props.id();

	$effect(() => {
		const at = forecastPoint(route);
		weather = null;
		if (!at) return;
		const request = new AbortController();
		void readWeather(at, request.signal).then((result) => {
			if (request.signal.aborted) return;
			now = Date.now();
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
			deadlines.push(...weather.warnings.map((w) => w.expires));
		const next = Math.min(...deadlines.filter((time) => time > now), now + 60000);
		const tick = () => {
			now = Date.now();
		};
		const timer = setTimeout(tick, next - now);
		document.addEventListener('visibilitychange', tick);
		return () => {
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', tick);
		};
	});
</script>

{#if weather?.days[0] && weather.issued + 1800000 > now && weather.days[0].day === localDay(weather.zone, now)}
	{@const today = weather.days[0]}
	<section aria-labelledby={heading}>
		<h2 id={heading}>Weather</h2>
		<p>Near the middle of the route · Local time ({weather.zone})</p>
		<p>
			Forecast by <a href="https://open-meteo.com/">Open-Meteo</a> ·
			<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Figures rounded.
			Conditions can change with elevation.
		</p>
		{#if weather.warnings === 'outside'}
			<p>U.S. National Weather Service alerts don’t cover this area.</p>
		{:else if weather.warnings === 'unavailable'}
			<p>We couldn’t check U.S. National Weather Service alerts.</p>
		{:else}
			<p>
				<a href="https://www.weather.gov/">U.S. National Weather Service</a> · Checked {formatDateTime(
					new Date(weather.checked),
					undefined,
					weather.zone
				)}
			</p>
			{#if now >= weather.checked + 300000 || weather.warnings.some((w) => w.expires <= now)}
				<p>Reload the page to check for current alerts.</p>
			{:else if weather.warnings.length === 0}
				<p>No alerts were reported for this point.</p>
			{/if}
			{#if now < weather.checked + 300000}
				{#each weather.warnings.filter((w) => w.expires > now) as warning, i (i)}
					<article>
						<h3>{warning.headline}</h3>
						<p>{warning.issuer}</p>
						<p>Expires {formatDateTime(new Date(warning.expires), undefined, weather.zone)}</p>
						<p>{warning.area}</p>
						<p>{warning.description}</p>
						{#if warning.instruction}<p>{warning.instruction}</p>{/if}
					</article>
				{/each}
			{/if}
		{/if}
		<p>Check local official warnings for the whole route before you set out.</p>
		<h3>Today · {today.condition}</h3>
		<p>
			Low {formatTemperature(today.low)} · High {formatTemperature(today.high)} · Peak wind {formatWind(
				today.wind
			)}
		</p>
		<p>Sunrise {today.sunrise ?? 'unavailable'} · Sunset {today.sunset ?? 'unavailable'}</p>
		<details>
			<summary>Today by the hour</summary>
			<GroupedList>
				{#each weather.hours as hour, i (i)}
					<li>
						<strong>{hour.time} · {hour.condition}</strong>
						<span>{formatTemperature(hour.temperature)} · Wind {formatWind(hour.wind)}</span>
						{#if hour.chance !== null}<span>
								Chance of precipitation {formatPercent(hour.chance / 100)}
							</span>{/if}
					</li>
				{/each}
			</GroupedList>
		</details>
		<details>
			<summary>Seven-day forecast</summary>
			<GroupedList>
				{#each weather.days as day (day.day)}
					<li>
						<strong>{formatWeekday(day.day)} · {day.condition}</strong>
						<span>Low {formatTemperature(day.low)} · High {formatTemperature(day.high)}</span>
						<span>Peak wind {formatWind(day.wind)}</span>
						<span>
							Sunrise {day.sunrise ?? 'unavailable'} · Sunset {day.sunset ?? 'unavailable'}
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
