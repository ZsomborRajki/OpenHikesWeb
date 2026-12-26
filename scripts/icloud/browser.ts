import { readLibrary, type Database } from './reader.ts';
const identifier = 'iCloud.tappium.com.OpenHikes';
declare const CloudKit: {
	configure(settings: object): void;
	getDefaultContainer(): {
		environment: string;
		containerIdentifier: string;
		setUpAuth(): Promise<unknown>;
		whenUserSignsIn(): Promise<unknown>;
		whenUserSignsOut(): Promise<void>;
		privateCloudDatabase: Database;
	};
};
function load() {
	return new Promise<void>((resolve, reject) => {
		const script = document.createElement('script');
		script.src = 'https://cdn.apple-cloudkit.com/ck/2/cloudkit.js';
		script.onload = () => resolve();
		script.onerror = () => reject(Error());
		document.head.append(script);
	});
}
function bindRead(
	container: ReturnType<typeof CloudKit.getDefaultContainer>,
	read: HTMLButtonElement,
	status: HTMLElement
) {
	read.disabled = false;
	const controller = new AbortController();
	const cancel = (message?: string) => {
		read.disabled = true;
		controller.abort();
		if (message) status.textContent = message;
	};
	void container.whenUserSignsOut().then(
		() => cancel('Signed out.'),
		() => cancel()
	);
	read.onclick = async () => {
		read.disabled = true;
		status.textContent = 'Reading private zones and hikes…';
		const result = await readLibrary({
			signal: controller.signal,
			database: container.privateCloudDatabase,
			request: (input, init) => fetch(input, init),
			now: () => performance.now()
		});
		if (!controller.signal.aborted) status.textContent = JSON.stringify(result, null, 2);
	};
}

function setup() {
	const token = document.querySelector<HTMLInputElement>('#token');
	const connect = document.querySelector<HTMLButtonElement>('#connect');
	const read = document.querySelector<HTMLButtonElement>('#read');
	const status = document.querySelector('pre');
	if (!token || !connect || !read || !status) return;
	connect.onclick = async () => {
		const apiToken = token.value.trim();
		token.value = '';
		if (!apiToken || location.origin !== 'http://localhost:8766' || window.top !== window) {
			status.textContent = 'Use localhost port 8766 and a development API token.';
			return;
		}
		connect.disabled = true;
		token.disabled = true;
		status.textContent = 'Loading Apple sign-in…';
		try {
			await load();
			CloudKit.configure({
				containers: [
					{
						containerIdentifier: identifier,
						environment: 'development',
						apiTokenAuth: { apiToken, persist: false }
					}
				]
			});
			const container = CloudKit.getDefaultContainer();
			if (container.environment !== 'development' || container.containerIdentifier !== identifier)
				throw Error();
			status.textContent = 'Waiting for sign-in…';
			if (!(await container.setUpAuth()) && !(await container.whenUserSignsIn())) throw Error();
			status.textContent = 'Signed in. Read only if you confirmed the disposable account.';
			bindRead(container, read, status);
		} catch {
			status.textContent = 'Apple sign-in setup failed. Close the profile and check registration.';
		}
	};
}
setup();
