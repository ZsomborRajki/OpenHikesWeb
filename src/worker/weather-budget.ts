export interface WeatherBudget {
	prepare(sql: string): { bind(period: number): { first(): Promise<unknown> } };
}

// One conditional write on the D1 primary authorizes one attempted call.
// Include both partial periods of every rolling window. Two five-minute
// buckets more than cover a minute, thirteen cover an hour and 289 a day.
// At 8,500 a day, even 31 days take at most 263,500 of 300,000. Reuse
// slots only after a full day and refuse a clock that has gone backwards.
const RESERVE = `
	INSERT INTO weather_calls (slot, period, calls)
	SELECT ?1 % 289, ?1, 1 FROM (
		SELECT MAX(period) AS latest,
			TOTAL(calls) FILTER (WHERE period >= ?1 - 1) AS recent,
			TOTAL(calls) FILTER (WHERE period >= ?1 - 12) AS hourly,
			TOTAL(calls) FILTER (WHERE period >= ?1 - 288) AS daily
		FROM weather_calls
	)
	WHERE COALESCE(latest, ?1) <= ?1 AND recent < 400 AND hourly < 4000 AND daily < 8500
	ON CONFLICT(slot) DO UPDATE SET
		calls = CASE WHEN period = ?1 THEN calls + 1 ELSE 1 END,
		period = ?1
	RETURNING calls`;

export async function reserveCall(database: WeatherBudget, now: () => number) {
	const start = now();
	const result = await database
		.prepare(RESERVE)
		.bind(Math.floor(start / 300_000))
		.first();
	// A delayed reservation cannot fund a burst outside its window.
	return result !== null && result !== undefined && now() - start < 30_000;
}
