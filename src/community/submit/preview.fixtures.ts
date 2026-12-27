import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { intake } from '../intake/intake.ts';
import { rehearsal } from '../intake/intake.fixtures.ts';

const assets = new Map([
	['/', 'submit/index.html'],
	['/tokens.css', '../lib/design/tokens.css'],
	['/submit/style.css', 'submit/style.css'],
	['/submit/demo.ts', 'submit/demo.ts'],
	['/submit/selection.ts', 'submit/selection.ts'],
	['/submit/form.ts', 'submit/form.ts'],
	['/submit/device.ts', 'submit/device.ts'],
	['/intake/keys.ts', 'intake/keys.ts']
]);

function asset(path: string) {
	const file = assets.get(path);
	if (!file) return new Response(null, { status: 404 });
	const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
	const script = file.endsWith('.ts');
	const type = file.endsWith('.html') ? 'text/html' : 'text/css';
	return new Response(script ? stripTypeScriptTypes(source) : source, {
		headers: {
			'Content-Type': (script ? 'text/javascript' : type) + '; charset=utf-8',
			'Content-Security-Policy':
				"default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
			'Cache-Control': 'no-store'
		}
	});
}

export async function preview() {
	const session = await rehearsal();
	async function handle(request: Request) {
		const path = new URL(request.url).pathname;
		if (path.startsWith('/api/')) return intake(request, 'loopback', session.env);
		if (path === '/challenge' && request.method === 'POST') return new Response(session.issue());
		return asset(path);
	}
	return { ...session, handle };
}
