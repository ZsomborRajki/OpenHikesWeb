//
// Run the owner command in a disposable directory. A test certificate must
// never land in the site's static files or the build CI uploads.
//

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = path.resolve('scripts/asset-links.ts');
const PLAY = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join(':');
const UPLOAD = PLAY.split(':').reverse().join(':');

function generate(...args: string[]) {
	const cwd = mkdtempSync(path.join(tmpdir(), 'openhikes-links-'));
	try {
		const { status, error } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd });
		if (error) throw error;
		const file = path.join(cwd, 'static/.well-known/assetlinks.json');
		return {
			status,
			statement: existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as unknown) : null
		};
	} finally {
		rmSync(cwd, { force: true, recursive: true });
	}
}

describe('Android App Links', () => {
	it.each([
		[UPLOAD, [PLAY.toUpperCase(), UPLOAD.toUpperCase()]],
		[PLAY.toUpperCase(), [PLAY.toUpperCase()]]
	] as const)(
		'delegates link handling only to the phone app for upload certificate %s',
		(upload, fingerprints) => {
			expect(generate(PLAY, upload)).toEqual({
				status: 0,
				statement: [
					{
						relation: ['delegate_permission/common.handle_all_urls'],
						target: {
							namespace: 'android_app',
							package_name: 'app.openhikes',
							sha256_cert_fingerprints: fingerprints
						}
					}
				]
			});
		}
	);

	it.each([
		[],
		[PLAY],
		['', UPLOAD],
		[PLAY, UPLOAD, PLAY],
		[PLAY.slice(0, 59), UPLOAD],
		[PLAY, UPLOAD.replaceAll(':', '')],
		[PLAY, UPLOAD.replace(':', '-')],
		[PLAY.replace('00', 'GG'), UPLOAD],
		[PLAY, UPLOAD + ':FF'],
		['SHA-256: ' + PLAY, UPLOAD]
	])('writes nothing for missing, extra or malformed input %#', (...args) => {
		expect(generate(...args)).toEqual({ status: 1, statement: null });
	});
});
