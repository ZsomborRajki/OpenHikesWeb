import { isCoordinate, type Coordinate } from '#lib/general/geodesy.ts';
import { validUntil, localDay, rounded, type Forecast, type Weather } from '#lib/hikes/weather.ts';
import type { Endpoint, Runtime } from './api.ts';
import type { RateLimiter } from './budget.ts';
import { edgeCache } from './edge-cache.ts';
import { alerts } from './nws-alerts.ts';
import { mayCover } from './nws-coverage.ts';
import { forecast, forecastURL } from './open-meteo.ts';
import { checkRequest, readBody } from './private-json.ts';
import { reserveCall, type WeatherBudget } from './weather-budget.ts';

interface Bindings {
	readonly WEATHER_BUDGET?: WeatherBudget;
	readonly WEATHER_READS?: RateLimiter;
	readonly CACHE_KEY?: string;
}
type Service = Runtime<Bindings>;
const namespace = 'weather-v2';
const lifetime = 1800;

function locationOf(body: unknown): Coordinate | null {
	if (!body || typeof body !== 'object' || !('latitude' in body) || !('longitude' in body))
		return null;
	const { latitude, longitude } = body;
	if (
		typeof latitude !== 'number' ||
		typeof longitude !== 'number' ||
		!isCoordinate(latitude, longitude)
	)
		return null;
	return rounded({ latitude, longitude });
}

async function cacheName(
	subtle: NonNullable<Service['subtle']>,
	secret: string,
	at: Coordinate,
	scope = namespace
) {
	const encoder = new TextEncoder();
	const key = await subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const digest = await subtle.sign('HMAC', key, encoder.encode(scope + ':' + JSON.stringify(at)));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Start with new headers. Override the visitor IP even for subrequests
// whose destination does not use Cloudflare. Never follow a redirect.
async function lookup(service: Service, url: URL, accept: string, maximum: number) {
	const request = new Request(url, {
		redirect: 'manual',
		cache: 'no-store',
		signal: AbortSignal.timeout(6000),
		headers: {
			accept,
			'user-agent': 'OpenHikes (https://openhikes.app/support/)',
			'cf-connecting-ip': '0.0.0.0',
			'x-real-ip': '0.0.0.0',
			'x-forwarded-for': '0.0.0.0'
		}
	});
	const response = await service.fetch(request);
	if (response.status !== 200) {
		await response.body?.cancel();
		throw new Error('Provider unavailable');
	}
	return readBody(response, maximum);
}

type Report = Pick<Weather, 'warnings' | 'checked'>;
const alertScope = 'nws-v1';
// Only opaque names and deadlines cross requests. A Worker cannot share
// another request's IO, so a simultaneous miss reports a missed check.
const checking = new Map<string, number>();

function freshFor(report: Report, now: number) {
	if (typeof report.warnings === 'string' || report.checked > now) return 0;
	return (Math.min(report.checked + 30000, ...report.warnings.map(validUntil)) - now) / 1000;
}

async function warnings(
	service: Service,
	at: Coordinate,
	secret: string,
	subtle: NonNullable<Service['subtle']>
): Promise<Report> {
	const checked = service.now();
	if (!mayCover(at)) return { warnings: 'outside', checked };
	const unavailable = { warnings: 'unavailable', checked } as const;
	try {
		const name = await cacheName(subtle, secret, at, alertScope);
		const cache = edgeCache(service, alertScope, name);
		const entry = await cache.read();
		if (entry?.status === 200 && 'text' in entry) {
			const report = JSON.parse(entry.text) as Report;
			if (freshFor(report, service.now()) > 0) return report;
		}
		for (const [key, until] of checking) if (until <= checked) checking.delete(key);
		if (checking.has(name)) return unavailable;
		checking.set(name, checked + 6000);
		try {
			const url = new URL('https://api.weather.gov/alerts/active');
			url.searchParams.set('point', at.latitude.toFixed(2) + ',' + at.longitude.toFixed(2));
			const raw = await lookup(service, url, 'application/geo+json', 512 * 1024);
			const report = { warnings: alerts(raw, service.now()), checked: service.now() };
			const ttl = Math.floor(freshFor(report, service.now()));
			if (ttl > 0) cache.keep({ status: 200, text: JSON.stringify(report) }, ttl);
			return report;
		} finally {
			checking.delete(name);
		}
	} catch {
		return unavailable;
	}
}

function cached(text: string, now: number) {
	try {
		const result = JSON.parse(text) as Forecast;
		// Midnight at the trail ends the forecast even before its half-hour is up.
		if (result.issued + lifetime * 1000 > now && result.days[0]?.day === localDay(result.zone, now))
			return result;
	} catch {
		// A damaged cache entry costs a fresh lookup.
	}
	return null;
}

export function openWeather(service: Service): Endpoint {
	const { WEATHER_BUDGET, WEATHER_READS, CACHE_KEY } = service.bindings;
	const { subtle, now } = service;
	if (!WEATHER_BUDGET || !WEATHER_READS || !CACHE_KEY?.trim() || !subtle)
		throw new Error('Weather unavailable');
	return {
		limiter: WEATHER_READS,
		checkRequest,
		async post(path, request) {
			if (path) return { status: 404, problem: 'notFound' };
			const at = locationOf(await readBody(request));
			if (!at || new URL(request.url).search) return { status: 400, problem: 'invalidPoint' };
			const cache = edgeCache(service, namespace, await cacheName(subtle, CACHE_KEY, at));
			const entry = await cache.read();
			let prediction = entry?.status === 200 && 'text' in entry ? cached(entry.text, now()) : null;
			if (!prediction) {
				if (!(await reserveCall(WEATHER_BUDGET, now)))
					return { status: 429, problem: 'tooMany', retryAfterSeconds: 300 };
				const raw = await lookup(service, forecastURL(at), 'application/json', 64 * 1024);
				prediction = forecast(raw, now());
				cache.keep({ status: 200, text: JSON.stringify(prediction) }, lifetime);
			}
			const notices = await warnings(service, at, CACHE_KEY, subtle);
			return {
				status: 200,
				body: { ...prediction, ...notices, served: now() } satisfies Weather
			};
		}
	};
}
