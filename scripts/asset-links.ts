//
// Run from the site root with the two public certificate fingerprints from
// Play Console. See AGENTS.md. Format checks cannot establish who owns a key.
//

import { mkdirSync, writeFileSync } from 'node:fs';

function fingerprint(value: string | undefined, certificate: string): string {
	if (!value || !/^(?:[0-9a-f]{2}:){31}[0-9a-f]{2}$/i.test(value)) {
		throw new Error(
			`Expected the ${certificate} certificate SHA-256 as 32 colon-separated hex pairs.`
		);
	}
	return value.toUpperCase();
}

const [play, upload, ...extra] = process.argv.slice(2);
if (extra.length)
	throw new Error('Supply only the app signing and upload certificate fingerprints.');
const certificates = new Set([
	fingerprint(play, 'app signing key'),
	fingerprint(upload, 'upload key')
]);

// Android narrows the domain to shared hikes in the phone manifest.
const statements = [
	{
		relation: ['delegate_permission/common.handle_all_urls'],
		target: {
			namespace: 'android_app',
			package_name: 'app.openhikes',
			sha256_cert_fingerprints: [...certificates]
		}
	}
];

mkdirSync('static/.well-known', { recursive: true });
writeFileSync('static/.well-known/assetlinks.json', JSON.stringify(statements, null, 2) + '\n');
