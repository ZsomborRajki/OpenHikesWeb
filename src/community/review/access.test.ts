import { describe, it, expect } from 'vitest';
import { identity } from './review.fixtures.ts';
import { reviewer } from './access.ts';

describe('Cloudflare Access', () => {
	it('requires a valid signature and a current approved human subject for this exact application', async () => {
		const now = () => 1800000000;
		const { access, keys, key, sign } = await identity(now);
		const check = (token: string) =>
			reviewer(
				new Request('https://review.invalid', { headers: { 'Cf-Access-Jwt-Assertion': token } }),
				access,
				now
			);
		for (const claims of [
			{ iss: 'https://other.invalid' },
			{ aud: ['wrong'] },
			{ type: 'service' },
			{ iat: now() + 1 },
			{ exp: now() },
			{ sub: 'guest' },
			{ sub: '' },
			{ nbf: now() + 1 }
		])
			await expect(check(await sign(claims))).rejects.toThrow();
		for (const h of [{ alg: 'none' }, { kid: 'other' }, { crit: ['jku'] }, { b64: false }])
			await expect(check(await sign({}, h))).rejects.toThrow();
		const token = await sign({ nbf: now() });
		await expect(check(token)).resolves.toBe('reviewer/first');
		const second = await identity(now);
		keys.unshift(second.key);
		await expect(check(token)).resolves.toBe('reviewer/first');
		await expect(check(await second.sign({ sub: 'second' }))).resolves.toBe('reviewer/second');
		await expect(check(await second.sign({}, { kid: key.kid }))).rejects.toThrow();
		keys.pop();
		await expect(check(token)).rejects.toThrow();
		access.issuer = 'http://team.invalid';
		await expect(check(await second.sign())).rejects.toThrow();
	});
});
