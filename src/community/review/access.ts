import { check, fields, json, required, number } from '../mirror/checks.ts';

export interface Access {
	issuer: string;
	audience: string;
	reviewers: ReadonlySet<string>;
	keys(url: string): Promise<(JsonWebKey & { kid: string })[]>;
}

function decode(raw: string) {
	check(/^[A-Za-z0-9_-]+$/.test(raw));
	const data = atob(raw.replaceAll('-', '+').replaceAll('_', '/'));
	check(btoa(data).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') === raw);
	return Uint8Array.from(data, (c) => c.charCodeAt(0));
}

// Only the provisioned team may supply public keys. Never follow a URL
// or import a key from the assertion. Recheck the subject on every asset.
export async function reviewer(request: Request, access: Access, now: () => number) {
	const token = required(request.headers.get('Cf-Access-Jwt-Assertion'));
	check(token.length <= 16384);
	const parts = token.split('.');
	const [header, payload, signature] = parts;
	check(
		parts.length === 3 && header !== undefined && payload !== undefined && signature !== undefined
	);
	const h = fields(json(decode(header)));
	check(h.alg === 'RS256' && h.crit === undefined && h.b64 === undefined);
	const kid = required(h.kid);
	const issuer = new URL(access.issuer);
	check(issuer.origin === access.issuer && issuer.protocol === 'https:');
	const keys = await access.keys(issuer.origin + '/cdn-cgi/access/certs');
	const found = keys.filter((k) => k.kid === kid);
	const jwk = found[0];
	check(found.length === 1 && jwk?.kty === 'RSA' && jwk.alg === 'RS256' && jwk.use === 'sig');
	const algorithm = 'RSASSA-PKCS1-v1_5';
	const key = await crypto.subtle.importKey(
		'jwk',
		jwk,
		{ name: algorithm, hash: 'SHA-256' },
		false,
		['verify']
	);
	const input = new TextEncoder().encode(header + '.' + payload);
	check(await crypto.subtle.verify(algorithm, key, decode(signature), input));
	return authorize(payload, access, now());
}
function authorize(payload: string, access: Access, time: number) {
	const claims = fields(json(decode(payload)));

	check(claims.iss === access.issuer && claims.type === 'app');
	check(Array.isArray(claims.aud) && claims.aud.includes(required(access.audience)));
	check(number(claims.iat) <= time && number(claims.exp) > time);
	if (claims.nbf !== undefined) check(number(claims.nbf) <= time);
	const subject = required(claims.sub);
	check(access.reviewers.has(subject));
	return 'reviewer/' + subject;
}
