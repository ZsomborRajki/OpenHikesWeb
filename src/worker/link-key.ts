/** A key as it is written: 32 bytes in lowercase hex. */
const LINK_KEY = /^[0-9a-f]{64}$/;
const BEARER = 'Bearer ';

/** The key a request carries in its `Authorization`, or `null` for none that could be one. */
export function linkKeyOf(headers: Headers): string | null {
	const value = headers.get('authorization') ?? '';
	const key = value.startsWith(BEARER) ? value.slice(BEARER.length) : '';
	return LINK_KEY.test(key) ? key : null;
}
