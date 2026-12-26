// Only synthetic requests on this loopback server receive a local assertion.
import { createServer, type IncomingMessage } from 'node:http';
import { demo, submit } from '../src/community/review/review.fixtures.ts';
import { recover } from '../src/community/review/decisions.ts';
import { sweep } from '../src/community/mirror/files.ts';

const origin = 'http://127.0.0.1:4374';
const session = await demo(origin);
session.stage.clock.time = Math.floor(Date.now() / 1000);
await submit(session.stage, null, 36);
session.stage.clock.time++;
await submit(session.stage, 'osm:r/42');
setInterval(() => {
	session.stage.clock.time = Math.floor(Date.now() / 1000);
	void sweep(session.env)
		.catch(() => 1)
		.then(async (failures) => {
			if (failures) session.env.alert();
			await recover(session.env).catch(() => session.env.alert());
		});
}, 60000).unref();

async function answer(req: IncomingMessage) {
	if (
		req.headers.host !== new URL(origin).host ||
		(req.headers.origin && req.headers.origin !== origin)
	)
		return new Response(null, { status: 403 });
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const data of req) {
		if (!Buffer.isBuffer(data)) throw new Error();
		size += data.length;
		if (size > 4096) return new Response(null, { status: 413 });
		chunks.push(data);
	}
	const headers = new Headers();
	for (const [key, value] of Object.entries(req.headers))
		if (typeof value === 'string') headers.set(key, value);
	session.stage.clock.time = Math.floor(Date.now() / 1000);
	return session.handle(
		new Request(origin + (req.url ?? '/'), {
			method: req.method ?? 'GET',
			headers,
			...(size ? { body: new Uint8Array(Buffer.concat(chunks)) } : {})
		})
	);
}

createServer((req, res) => {
	void answer(req)
		.then(async (response) => {
			res.writeHead(response.status, Object.fromEntries(response.headers));
			res.end(Buffer.from(await response.arrayBuffer()));
		})
		.catch(() => {
			res.writeHead(500).end();
		});
}).listen(4374, '127.0.0.1');
