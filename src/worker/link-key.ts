//
// Who may write a link. A phone with no account cannot sign in to save a
// hike, so it holds a key instead: 256 random bits it makes for one link and
// keeps to itself. The link id is that key's hash, which settles three things
// without the site keeping anything about who shared what:
//
// - Only the key's holder can save under an id or stop it. A recipient has
//   the id, and no way back from it to the key.
// - Nobody can save under an id of their choosing, so an id the iOS app made
//   can never be taken over, even once its record is gone.
// - The phone knows the id before it sends anything, so a save whose answer
//   was lost can be sent again, or stopped.
//
// The Android app derives an id the same way, and both suites pin the same
// key to the same id.
//

/** SHA-256, handed in as the platform has it. */
export type Digest = (bytes: Uint8Array<ArrayBuffer>) => Promise<ArrayBuffer>;

/** A key as it is written: 32 bytes in lowercase hex. */
const LINK_KEY = /^[0-9a-f]{64}$/;
const BEARER = 'Bearer ';

const ID_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ID_LENGTH = 22;

/** The key a request carries in its `Authorization`, or `null` for none that could be one. */
export function linkKeyOf(headers: Headers): string | null {
	const value = headers.get('authorization') ?? '';
	const key = value.startsWith(BEARER) ? value.slice(BEARER.length) : '';
	return LINK_KEY.test(key) ? key : null;
}

/**
 * The link id `key` opens: the SHA-256 of the key as it is written, read as
 * one big-endian number, whose last 22 digits in base 62 are the id, highest
 * first.
 */
export async function linkIdOf(key: string, digest: Digest): Promise<string> {
	const hash = new Uint8Array(await digest(new TextEncoder().encode(key)));
	let number = hash.reduce((total, byte) => (total << 8n) | BigInt(byte), 0n);
	let id = '';
	while (id.length < ID_LENGTH) {
		id = ID_DIGITS.charAt(Number(number % 62n)) + id;
		number /= 62n;
	}
	return id;
}
