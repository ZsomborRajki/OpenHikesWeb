/** A single synthetic exchange. Each writer removes only its own verified file. */
const api = 'https://www.googleapis.com';
const files = '/drive/v3/files';
const space = 'appDataFolder';
type Request = (url: string, init?: RequestInit) => Promise<Response>;

function id(value: unknown): string {
	if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/.test(value)) throw Error('Invalid ID');
	return value;
}

export function marker(nonce: string, writer: 'web' | 'android') {
	if (!/^[a-f0-9]{32}$/.test(nonce)) throw Error('Invalid run');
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
	const response = await request(`${api}${files}?${params.toString()}`);
	if (response.status !== 200) throw Error('List failed');
	const page = (await response.json()) as {
		nextPageToken?: string;
		incompleteSearch?: boolean;
		files: { name: string; id: string }[];
	};
	// With a unique name any ambiguity is a failed check, including partial results.
	if (
		page.nextPageToken !== undefined ||
		page.incompleteSearch ||
		!Array.isArray(page.files) ||
		page.files.length > 1
	)
		throw Error('Ambiguous list');
	if (page.files.length === 0) return;
	const entry = page.files[0];
	if (entry?.name !== file.name) throw Error('Unexpected name');
	return id(entry.id);
}

export async function create(request: Request, file: Marker) {
	if (await listed(request, file)) throw Error('Already exists');
	const metadata = JSON.stringify({ name: file.name, parents: [space] });
	const body = [
		'--ohprobe',
		'Content-Type: application/json; charset=UTF-8',
		'',
		metadata,
		'--ohprobe',
		'Content-Type: text/plain',
		'',
		file.body,
		'--ohprobe--',
		''
	].join('\r\n');
	const response = await request(`${api}/upload${files}?uploadType=multipart&fields=id`, {
		method: 'POST',
		headers: { 'Content-Type': 'multipart/related; boundary=ohprobe' },
		body
	});
	if (response.status !== 200) throw Error('Upload failed');
	return id(((await response.json()) as { id: unknown }).id);
}

export async function check(
	request: Request,
	file: Marker,
	expected: string,
	operation: 'read' | 'absent' | 'remove' | 'recover'
) {
	if (operation !== 'recover') id(expected);
	const found = await listed(request, file);
	if (operation === 'recover') expected = id(found);
	const url = `${api}${files}/${expected}`;
	if (found !== (operation === 'absent' ? undefined : expected)) throw Error('List mismatch');
	const response = await request(`${url}?alt=media`);
	if (operation === 'absent') {
		if (response.status !== 404) throw Error('Expected missing file');
		return;
	}
	await verifyBody(response, file);
	if (operation === 'recover') return expected;
	if (operation === 'remove' && (await request(url, { method: 'DELETE' })).status !== 204)
		throw Error('Removal failed');
}

async function verifyBody(response: Response, file: Marker) {
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (
		response.status !== 200 ||
		bytes.length !== file.body.length ||
		!bytes.every((byte, index) => byte === file.body.charCodeAt(index))
	)
		throw Error('Read failed');
}
