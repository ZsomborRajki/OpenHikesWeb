import { uploadID } from '../intake/keys.ts';
import { sweepWaiting } from '../intake/cleanup.ts';
import { Problem, type Storage } from '../intake/parts.ts';
import { rows } from '../mirror/catalog.ts';
import { check } from '../mirror/checks.ts';
import { drainQueue, sweep, type Services } from '../mirror/files.ts';

export interface Review extends Omit<Services, 'source'> {
	waiting: Storage;
	alert(): void;
}

interface Event {
	submission_id: string;
	action: string;
	actor: string;
	decided_at: number;
}

// PUBLISHED serializes even an unseen withdrawal against an uncertain
// publication. Copy its receipt at least once, acknowledge only after commit.
async function reconcile(env: Review) {
	const events = await rows<Event>(
		env.db,
		'SELECT * FROM web_events WHERE pending=1 ORDER BY decided_at,action'
	);
	for (const e of events) {
		await rows(
			env.waiting.db,
			`INSERT INTO decisions VALUES (?,?,?,?)
 ON CONFLICT(submission_id,action) DO NOTHING`,
			e.submission_id,
			e.action,
			e.actor,
			e.decided_at
		);
		await rows(
			env.db,
			'UPDATE web_events SET pending=0 WHERE submission_id=? AND action=?',
			e.submission_id,
			e.action
		);
	}
}

export class CleanupPending extends Error {}

async function cleanWaiting(env: Review) {
	const failed = await reconcile(env).then(
		() => false,
		() => true
	);
	const pending = await sweepWaiting(env.waiting.db, env.waiting.files);
	return failed || pending > 0;
}

// A stalled purge must not delay removal of the private upload. Keep
// outstanding receipts until storage confirms deletion, even on timeout.
export async function recover(
	env: Review,
	scheduled = false,
	deadline = AbortSignal.timeout(30000)
) {
	const tasks = Promise.allSettled([scheduled ? sweep(env) : drainQueue(env), cleanWaiting(env)]);
	const timeout = Promise.withResolvers<null>();
	const stop = () => timeout.resolve(null);
	if (deadline.aborted) stop();
	else deadline.addEventListener('abort', stop, { once: true });
	const results = await Promise.race([tasks, timeout.promise]);
	deadline.removeEventListener('abort', stop);
	if (!results || results.some((r) => r.status === 'rejected' || r.value)) {
		env.alert();
		throw new CleanupPending();
	}
}

export async function withdraw(env: Review, id: string, key: string) {
	check((await uploadID(key)) === id);
	await rows(
		env.db,
		`INSERT INTO web_events(submission_id,action,actor) VALUES (?,'withdraw','author')
 ON CONFLICT(submission_id,action) DO NOTHING`,
		id
	);
	await recover(env);
}

export async function remove(env: Review, id: string, actor: string) {
	const [row] = await rows(
		env.db,
		`INSERT INTO web_events(submission_id,action,actor)
 SELECT submission_id,'remove',? FROM (
 SELECT id,submission_id FROM hikes WHERE source='web'
 UNION ALL SELECT id,submission_id FROM contributions WHERE source='web')
 WHERE id=? RETURNING submission_id`,
		actor,
		id
	);
	if (!row) throw new Problem(409);
	await recover(env);
}

export interface Claim {
	id: string;
	actor: string;
	started: number;
}

// The winner has five minutes on the publishing clock. Leave an extra
// minute between owners for clock skew, then recover before reclaiming.
export async function claim(env: Review, id: string, actor: string): Promise<Claim> {
	await reconcile(env);
	const [winner] = await rows<{ submission_id: string; claimed_at: number }>(
		env.waiting.db,
		`UPDATE notices SET claimed_by=?,claimed_at=unixepoch()
 WHERE submission_id=? AND (claimed_by IS NULL OR claimed_at+360<=unixepoch())
 RETURNING submission_id,claimed_at`,
		actor,
		id
	);
	if (winner?.submission_id !== id) throw new Problem(409);
	return { id, actor, started: winner.claimed_at };
}

export async function decline(env: Review, { id, actor, started }: Claim) {
	const [row] = await rows(
		env.db,
		`INSERT INTO web_events(submission_id,action,actor)
 SELECT ?,'decline',? WHERE ?+300>unixepoch()
 AND NOT EXISTS(SELECT 1 FROM web_events WHERE submission_id=?) RETURNING submission_id`,
		id,
		actor,
		started,
		id
	);
	if (!row) throw new Problem(409);
	await recover(env);
}
