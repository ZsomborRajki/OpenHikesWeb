import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { rehearsal } from '../intake/intake.fixtures.ts';
import { intake } from '../intake/intake.ts';
import { digest, uploadID } from '../intake/keys.ts';
import { check } from '../mirror/checks.ts';
import { adapter, databaseFor, jpeg } from '../offline.fixtures.ts';
import { publicDemo } from './public.fixtures.ts';
import { withdraw } from './decisions.ts';
import { review, type Host } from './worker.ts';

const issuer = 'https://team.invalid';
const audience = 'local';
const algorithm = 'RSASSA-PKCS1-v1_5';
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

export async function identity(now: () => number) {
	const pair = await crypto.subtle.generateKey(
		{
			name: algorithm,
			hash: 'SHA-256',
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1])
		},
		false,
		['sign', 'verify']
	);
	const key = {
		...(await crypto.subtle.exportKey('jwk', pair.publicKey)),
		use: 'sig',
		kid: crypto.randomUUID()
	};
	const keys = [key];
	const access = {
		issuer,
		audience,
		reviewers: new Set(['first', 'second']),
		keys: (url: string) => {
			check(url === issuer + '/cdn-cgi/access/certs');
			return Promise.resolve(keys);
		}
	};
	async function sign(claims: object = {}, header: object = {}) {
		const head = encode({ alg: 'RS256', kid: key.kid, ...header });
		const payload = encode({
			iss: issuer,
			aud: [audience],
			type: 'app',
			sub: 'first',
			iat: now(),
			exp: now() + 120,
			...claims
		});
		const data = head + '.' + payload;
		const signature = await crypto.subtle.sign(
			algorithm,
			pair.privateKey,
			new TextEncoder().encode(data)
		);
		return data + '.' + Buffer.from(signature).toString('base64url');
	}
	return { access, keys, key, sign };
}

function asset(path: string) {
	const source = path === '/tokens.css' ? '../../lib/design/tokens.css' : '.' + path;
	return new Response(readFileSync(new URL(source, import.meta.url), 'utf8'), {
		headers: { 'Content-Type': path.endsWith('.js') ? 'text/javascript' : 'text/css' }
	});
}

type Stage = Awaited<ReturnType<typeof rehearsal>>;
const coordinate = { latitude: 45, longitude: 10 };

export async function submit(
	stage: Stage,
	listing: string | null = null,
	count = 2,
	route = sampleRoute()
) {
	const author = randomBytes(32).toString('hex');
	const key = randomBytes(32).toString('hex');
	const id = await uploadID(key);
	const endpoint = 'https://upload.invalid/api/community/v1/uploads/' + id;
	const photo = await jpeg();
	const rawDigest = await digest(photo);

	const manifest = {
		kind: listing ? 'photos' : 'hike',
		listing,
		authorName: 'Eva',
		day: null,
		email: 'local@example.invalid',
		title: listing ? null : 'Ridge walk',
		notes: listing ? null : 'Gate <closed> & quiet',
		routeDigest: listing ? null : await digest(route),
		photos: Array.from({ length: count }, (_, i) => ({
			rawDigest,
			coordinate: i % 2 ? coordinate : null
		}))
	};
	function call(method = 'GET', path = '', data?: Uint8Array) {
		return intake(
			new Request(endpoint + path, {
				method,
				headers: {
					Authorization: 'Bearer ' + key,
					...(data ? { 'Content-Length': String(data.length) } : {}),
					...(!path && method === 'PUT'
						? { 'Upload-Author': author, 'Upload-Challenge': stage.issue() }
						: {})
				},
				...(data ? { body: new Uint8Array(data) } : {})
			}),
			'loopback',
			stage.env
		);
	}
	check((await call('PUT', '', Buffer.from(JSON.stringify(manifest)))).ok);
	for (let i = listing ? 0 : -1; i < count; i++)
		check((await call('PUT', '/parts/' + String(i), i === -1 ? route : photo)).ok);
	check((await call('POST', '/finish')).ok);
	return { id, key, call, path: '/review/' + id };
}

function files(): Host['files'] & { read(key: string): Promise<Uint8Array> } {
	const data = new Map<string, { owner: string; bytes: Uint8Array }>();
	return {
		read: (key) => Promise.resolve(data.get(key)?.bytes ?? new Uint8Array()),
		create(key, bytes, owner) {
			if (data.has(key)) return Promise.resolve(false);
			data.set(key, { owner, bytes });
			return Promise.resolve(true);
		},
		eraseOwned(key, owner) {
			if (data.has(key) && data.get(key)?.owner !== owner) return Promise.resolve(false);
			data.delete(key);
			return Promise.resolve(true);
		},
		list: (prefix, after = '') =>
			Promise.resolve([...data.keys()].filter((k) => k.startsWith(prefix) && k > after).sort()),
		erase: () => Promise.reject(new Error()),
		purge: () => Promise.resolve()
	};
}

export async function demo(origin: string) {
	const stage = await rehearsal();
	const db = databaseFor('published');
	db.function('unixepoch', () => stage.clock.time);
	const { access, sign } = await identity(() => stage.env.now());
	const random = () => randomBytes(16).toString('hex');
	const bucket = files();
	const published = publicDemo(
		adapter(db),
		(key) => bucket.read(key),
		() => stage.clock.time
	);
	bucket.purge = (generation) => published.purge(generation);
	const env: Host = {
		db: adapter(db),
		waiting: stage.env,
		alert: () => {
			process.stderr.write('Community review cleanup pending\n');
		},
		files: bucket,
		images: stage.env.images,
		now: () => stage.env.now(),
		generation: random,
		ownerNonce: random,
		digest,
		asset,
		access,
		origin
	};
	stage.env.withdraw = (id, key) => withdraw(env, id, key);
	async function handle(request: Request) {
		request.headers.set('Cf-Access-Jwt-Assertion', await sign());
		return review(request, env);
	}
	return {
		stage,
		published,
		env,
		db,
		handle,
		sign,
		close() {
			stage.db.close();
			db.close();
		}
	};
}

function sampleRoute() {
	return Buffer.from(
		JSON.stringify({
			route: [
				{ ...coordinate, elevation: 120 },
				{ latitude: 45.008, longitude: 10.01, elevation: 200 },
				{ latitude: 45.01, longitude: 10, elevation: 160 }
			],
			places: [
				{
					id: crypto.randomUUID(),
					...coordinate,
					symbol: 'water',
					name: 'Spring',
					note: 'By the bend'
				}
			]
		})
	);
}
