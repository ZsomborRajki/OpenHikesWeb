// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://localhost:8766/"}
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, afterEach } from 'vitest';

async function openProbe(environment: string) {
	document.body.innerHTML = readFileSync('scripts/icloud/index.html', 'utf8');
	const fetchAllRecordZones = vi.fn().mockRejectedValue(Error('secret'));
	const setUpAuth = vi.fn().mockResolvedValue(null);
	const signOut = Promise.withResolvers<undefined>();
	const configure = vi.fn();
	vi.stubGlobal('CloudKit', {
		configure,
		getDefaultContainer: () => ({
			environment,
			containerIdentifier: 'iCloud.tappium.com.OpenHikes',
			setUpAuth,
			whenUserSignsIn: () => Promise.resolve({ id: 'secret' }),
			whenUserSignsOut: () => signOut.promise,
			privateCloudDatabase: { fetchAllRecordZones }
		})
	});
	await import('./browser.ts');
	const token = document.querySelector('input');
	const connect = document.querySelector<HTMLButtonElement>('#connect');
	const read = document.querySelector<HTMLButtonElement>('#read');
	if (!token || !connect || !read) throw Error();
	const value = crypto.randomUUID();
	token.value = value;
	connect.click();
	expect(token.value).toBe('');
	document.head.querySelector('script')?.dispatchEvent(new Event('load'));
	return { value, configure, setUpAuth, fetchAllRecordZones, read, signOut };
}
describe('Local CloudKit sign-in', () => {
	afterEach(() => {
		vi.resetModules();
		vi.unstubAllGlobals();
		document.head.replaceChildren();
	});
	it('stops before authentication if the SDK returns production', async () => {
		const { value, setUpAuth, read, configure } = await openProbe('production');
		expect(configure).toHaveBeenCalledWith({
			containers: [
				{
					environment: 'development',
					containerIdentifier: 'iCloud.tappium.com.OpenHikes',
					apiTokenAuth: { apiToken: value, persist: false }
				}
			]
		});
		expect(setUpAuth).not.toHaveBeenCalled();
		expect(read.disabled).toBe(true);
		expect(document.body.textContent).toContain('setup failed');
	});
	it('waits for the read button and never displays identity or exception text', async () => {
		const { read, fetchAllRecordZones, signOut } = await openProbe('development');
		await vi.waitFor(() => expect(read.disabled).toBe(false));
		expect(fetchAllRecordZones).not.toHaveBeenCalled();
		read.click();
		read.click();
		await vi.waitFor(() => expect(document.body.textContent).toContain('zones failed'));
		expect(fetchAllRecordZones).toHaveBeenCalledTimes(1);
		expect(document.body.textContent).not.toContain('secret');
		signOut.resolve(undefined);
		await vi.waitFor(() => expect(document.body.textContent).toContain('Signed out.'));
	});
});
