//
// Check the built site itself. Until both public certificates are confirmed
// the build has no statement, and no test plants one in the public tree.
//

import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';

test('Android receives the exact published statement without redirects or a page fallback', async ({
	request
}) => {
	const route = '/.well-known/assetlinks.json';
	const file = 'static' + route;
	const response = await request.get(route, { maxRedirects: 0 });
	if (!existsSync(file)) {
		expect(response.headers()['content-type']).not.toMatch(/^application\/json/i);
		return;
	}
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toMatch(/^application\/json(?:;|$)/i);
	expect(await response.text()).toBe(readFileSync(file, 'utf8'));
});
