/** A single synthetic exchange. Each writer removes only its own verified file. */
const api = 'https://www.googleapis.com';
const files = '/drive/v3/files';
const space = 'appDataFolder';
type Request = (url: string, init?: RequestInit) => Promise<Response>;

// Only fixed descriptions and HTTP codes may reach the tester.
export class ProbeFailure extends Error {
	constructor(reason: string, status?: number) {
		super(status === undefined ? reason : `${reason} (HTTP ${String(status)})`);
	}
}

async function send(request: Request, stage: string, url: string, init?: RequestInit) {
	try {
		return await request(url, init);
	} catch {
		throw new ProbeFailure(`${stage} request failed`);
	}
}

async function payload<T>(response: Response, stage: string, read: () => Promise<T>) {
	if (response.status !== 200) throw new ProbeFailure(`${stage} failed`, response.status);
	try {
		return await read();
	} catch {
		throw new ProbeFailure(`${stage} response unreadable`, response.status);
	}
}

// Every member in valid JSON has one colon outside strings. Repeated keys,
// including escaped spellings, lose a member when the parser builds its tree.
function members(text: string) {
	let count = 0;
	let quoted = false;
	let escaped = false;
	for (const character of text) {
		if (escaped) escaped = false;
		else if (character === '\\') escaped = true;
		else if (character === '"') quoted = !quoted;
		else if (!quoted && character === ':') count++;
	}
	return count;
}

async function metadata(response: Response) {
	const text = new TextDecoder('utf-8', { fatal: true }).decode(await response.arrayBuffer());
	const result: unknown = JSON.parse(text);
	if (members(text) !== members(JSON.stringify(result))) throw Error('Duplicate key');
	return result;
}

function id(value: unknown, stage = 'Input'): string {
	if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/.test(value))
		throw new ProbeFailure(`${stage}: Invalid ID`, stage === 'Input' ? undefined : 200);
	return value;
}

export function marker(nonce: string, writer: 'web' | 'android') {
	if (!/^[a-f0-9]{32}$/.test(nonce)) throw new ProbeFailure('Invalid run');
	const name = `oh-probe-${nonce}-${writer}.txt`;
	return { name, body: `openhikes-probe-v1:${writer}:${nonce}` };
}

type Marker = ReturnType<typeof marker>;

async function listed(request: Request, file: Marker) {
	const params = new URLSearchParams({
		spaces: space,
		q: `name = '${file.name}' and trashed = false`,
		fields: 'nextPageToken,incompleteSearch,files(id,name)'
	});
	const response = await send(request, 'List', `${api}${files}?${params.toString()}`);

	const page = (await payload(response, 'List', () => metadata(response))) as {
		nextPageToken?: string;
		incompleteSearch?: unknown;
		files: { name: string; id: string }[];
	} | null;
	// With a unique name any ambiguity is a failed check, including partial results.
	if (
		!page ||
		page.nextPageToken !== undefined ||
		(page.incompleteSearch !== undefined && page.incompleteSearch !== false) ||
		!Array.isArray(page.files) ||
		page.files.length > 1
	)
		throw new ProbeFailure('List: Ambiguous list', 200);
	if (page.files.length === 0) return;
	const entry = page.files[0];
	if (entry?.name !== file.name) throw new ProbeFailure('List: Unexpected name', 200);
	return id(entry.id, 'List');
}

export async function create(request: Request, file: Marker) {
	if (await listed(request, file)) throw new ProbeFailure('List: Already exists', 200);
	const properties = JSON.stringify({ name: file.name, parents: [space] });
	const body = [
		'--ohprobe',
		'Content-Type: application/json; charset=UTF-8',
		'',
		properties,
		'--ohprobe',
		'Content-Type: text/plain',
		'',
		file.body,
		'--ohprobe--',
		''
	].join('\r\n');
	const response = await send(
		request,
		'Upload',
		`${api}/upload${files}?uploadType=multipart&fields=id`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'multipart/related; boundary=ohprobe' },
			body
		}
	);

	return id(
		(
			(await payload(response, 'Upload', () => metadata(response))) as {
				id: unknown;
			} | null
		)?.id,
		'Upload'
	);
}

export async function check(
	request: Request,
	file: Marker,
	expected: string,
	operation: 'read' | 'absent' | 'remove' | 'recover'
) {
	if (operation !== 'recover') id(expected);
	const found = await listed(request, file);
	if (operation === 'recover') expected = id(found, 'List');
	const url = `${api}${files}/${expected}`;
	if (found !== (operation === 'absent' ? undefined : expected))
		throw new ProbeFailure(found ? 'List ID mismatch' : 'List missing file', 200);
	const response = await send(request, 'Download', `${url}?alt=media`);
	if (operation === 'absent') {
		if (response.status !== 404)
			throw new ProbeFailure('Download: expected missing file', response.status);
		return;
	}
	await verifyBody(response, file);
	if (operation === 'recover') return expected;
	if (operation === 'remove') {
		const deletion = await send(request, 'Removal', url, { method: 'DELETE' });
		if (deletion.status !== 204) throw new ProbeFailure('Removal failed', deletion.status);
	}
}

async function verifyBody(response: Response, file: Marker) {
	const bytes = new Uint8Array(await payload(response, 'Download', () => response.arrayBuffer()));
	if (
		bytes.length !== file.body.length ||
		!bytes.every((byte, index) => byte === file.body.charCodeAt(index))
	)
		throw new ProbeFailure('Content mismatch', response.status);
}
