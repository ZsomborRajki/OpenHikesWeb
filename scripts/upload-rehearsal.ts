// Standalone, synthetic loopback rehearsal. Never imported by the site.
import { createServer, type IncomingMessage } from 'node:http';
import { preview } from '../src/community/submit/preview.fixtures.ts';
import { sweepWaiting } from '../src/community/intake/cleanup.ts';

const origin = 'http://127.0.0.1:4372';
const session = await preview();
session.clock.time = Math.floor(Date.now() / 1000);
setInterval(() => {
	session.clock.time = Math.floor(Date.now() / 1000);
	void sweepWaiting(session.env.db, session.env.files);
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
		if (size > 64 * 1024 * 1024) return new Response(null, { status: 413 });
		chunks.push(data);
	}
	const headers = new Headers();
	for (const [key, value] of Object.entries(req.headers))
		if (typeof value === 'string') headers.set(key, value);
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
}).listen(4372, '127.0.0.1');
