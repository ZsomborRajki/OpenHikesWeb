import { describe, it, expect } from 'vitest';
import { check, create, marker } from './protocol.ts';

const nonce = '1234567890abcdef'.repeat(2);
const web = marker(nonce, 'web');
const android = marker(nonce, 'android');
const entry = { id: 'web-ID_1', name: web.name };

function invalidUtf8(fields: string) {
	const bytes = new TextEncoder().encode(`{"incompleteSearch!":true,${fields}}`);
	bytes[bytes.indexOf(33)] = 0xff;
	return bytes;
}

function replies(...responses: Response[]) {
	const calls: { url: string; init: RequestInit }[] = [];
	const request = (url: string, init: RequestInit = {}) => {
		calls.push({ url, init });
		const response = responses.shift();
		if (!response) throw Error('No more responses');
		return Promise.resolve(response);
	};
	return { request, calls };
}

describe('Drive interoperability probe', () => {
	it('creates a unique synthetic marker and returns the server ID', async () => {
		const { request, calls } = replies(
			Response.json({ files: [] }),
			Response.json({ id: entry.id })
		);
		expect(await create(request, web)).toBe(entry.id);
		const list = new URL(calls[0]?.url ?? '');
		expect(list.searchParams.get('spaces')).toBe('appDataFolder');
		expect(list.searchParams.get('q')).toBe(
			`name = 'oh-probe-${nonce}-web.txt' and trashed = false`
		);
		expect(calls[1]?.url).toBe(
			'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id'
		);
		expect(calls[1]?.init.method).toBe('POST');
		expect(calls[1]?.init.body).toContain(`{"name":"${web.name}","parents":["appDataFolder"]}`);
		expect(calls[1]?.init.body).toContain(`\r\n\r\nopenhikes-probe-v1:web:${nonce}\r\n--ohprobe--`);
	});

	it('requires the other writer’s exact list entry and media bytes', async () => {
		for (const [file, id] of [
			[web, entry.id],
			[android, 'android-ID']
		] as const) {
			const { request, calls } = replies(
				Response.json({ files: [{ id, name: file.name }] }),
				new Response(file.body)
			);
			await check(request, file, id, 'read');
			expect(calls[1]?.url).toBe(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
		}
	});

	it('refuses malformed identifiers and existing names before writing', async () => {
		const { request, calls } = replies(Response.json({ files: [entry] }));
		expect(() => marker("bad'", 'web')).toThrow();
		await expect(check(request, web, '../bad', 'remove')).rejects.toThrow('Invalid ID');
		await expect(create(request, web)).rejects.toThrow('Already exists');
		expect(calls).toHaveLength(1);
	});

	it('requires a complete empty list and an independent 404 for an isolation control', async () => {
		for (const status of [200, 401, 403, 500]) {
			const { request } = replies(Response.json({ files: [] }), new Response(null, { status }));
			await expect(check(request, android, 'android-ID', 'absent')).rejects.toThrow(
				`Download: expected missing file (HTTP ${String(status)})`
			);
		}
		const { request } = replies(Response.json({ files: [] }), new Response(null, { status: 404 }));
		await expect(check(request, android, 'android-ID', 'absent')).resolves.toBeUndefined();
	});

	it.each([
		{ files: [] },
		{ files: [entry, entry] },
		{ files: [{ ...entry, id: 'other' }] },
		{ files: [{ ...entry, name: android.name }] },
		{ files: [entry], nextPageToken: 'more' },
		{ files: [null] },
		{ files: [42] },
		{ files: [{ ...entry, name: [web.name] }] },
		{ files: [{ ...entry, name: 42 }] },
		{ files: [entry], incompleteSearch: null },
		{ files: [entry], incompleteSearch: 0 },
		{ files: [entry], incompleteSearch: 1 },
		{ files: [entry], incompleteSearch: 'false' },
		{ files: [entry], incompleteSearch: true }
	])('refuses ambiguous or mismatched lists before cleanup %#', async (page) => {
		const { request, calls } = replies(Response.json(page));
		await expect(check(request, web, entry.id, 'remove')).rejects.toThrow();
		expect(calls).toHaveLength(1);
	});

	it.each([
		invalidUtf8(`"files":[${JSON.stringify(entry)}]`),
		`{"incompleteSearch":true,"incompleteSearch":false,"files":[${JSON.stringify(entry)}]}`,
		`{"files":[],"fi\\u006ces":[${JSON.stringify(entry)}]}`,
		`{"files":[{"id":"other","\\u0069d":"${entry.id}","name":"${entry.name}"}]}`
	])('rejects invalid UTF-8 and repeated list fields before download %#', async (body) => {
		const { request, calls } = replies(new Response(body));
		await expect(check(request, web, entry.id, 'remove')).rejects.toThrow(
			'List response unreadable'
		);
		expect(calls).toHaveLength(1);
	});

	it.each([invalidUtf8('"id":"ok"'), '{"id":"other","id":"ok"}', '{"id":"other","\\u0069d":"ok"}'])(
		'rejects invalid UTF-8 and repeated fields in the upload reply %#',
		async (body) => {
			const { request } = replies(Response.json({ files: [] }), new Response(body));
			await expect(create(request, web)).rejects.toThrow('Upload response unreadable');
		}
	);

	it('allows punctuation and escaped quotes inside strings', async () => {
		const extra = [{ id: 'value":\\', note: ': : "' }];
		const { request } = replies(Response.json({ files: [entry], extra }), new Response(web.body));
		await expect(check(request, web, entry.id, 'read')).resolves.toBeUndefined();
	});

	it.each([null, 42, true])('rejects a non-string ID on upload and cleanup %#', async (id) => {
		const { request, calls } = replies(
			Response.json({ files: [] }),
			Response.json({ id }),
			Response.json({ files: [{ ...entry, id }] })
		);
		await expect(create(request, web)).rejects.toThrow('Upload: Invalid ID');
		await expect(check(request, web, String(id), 'remove')).rejects.toThrow('List: Invalid ID');
		expect(calls).toHaveLength(3);
	});

	it.each(['', web.body + '\n', android.body, marker('0'.repeat(32), 'web').body])(
		'preserves a file with unexpected contents %#',
		async (body) => {
			const { request, calls } = replies(Response.json({ files: [entry] }), new Response(body));
			await expect(check(request, web, entry.id, 'remove')).rejects.toThrow(
				'Content mismatch (HTTP 200)'
			);
			expect(calls).toHaveLength(2);
		}
	);

	it('recovers a lost ID only after reading back the exact marker', async () => {
		const { request, calls } = replies(Response.json({ files: [entry] }), new Response(web.body));
		expect(await check(request, web, '', 'recover')).toBe(entry.id);
		expect(calls).toHaveLength(2);
	});

	it('deletes only the matching marker and checks the result', async () => {
		for (const status of [204, 403]) {
			const { request, calls } = replies(
				Response.json({ files: [entry], incompleteSearch: false }),
				new Response(web.body),
				new Response(null, { status })
			);
			const result = check(request, web, entry.id, 'remove');
			if (status === 204) await expect(result).resolves.toBeUndefined();
			else await expect(result).rejects.toThrow('Removal failed (HTTP 403)');
			expect(calls[2]).toEqual({
				url: `https://www.googleapis.com/drive/v3/files/${entry.id}`,
				init: { method: 'DELETE' }
			});
		}
	});
});
