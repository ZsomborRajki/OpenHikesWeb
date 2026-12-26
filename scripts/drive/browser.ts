import { check, create, marker, ProbeFailure } from './protocol.ts';

const scope = 'https://www.googleapis.com/auth/drive.appdata';
declare const google: {
	accounts: {
		oauth2: {
			initTokenClient(options: {
				client_id: string;
				scope: string;
				include_granted_scopes: false;
				prompt: 'select_account';
				callback: (response: { access_token?: string; scope?: string; error?: string }) => void;
				error_callback: () => void;
			}): { requestAccessToken(): void };
		};
	};
};

function authorize(client: string) {
	return new Promise<string>((resolve, reject) => {
		const fail = (reason: string) => reject(new ProbeFailure(reason));
		google.accounts.oauth2
			.initTokenClient({
				client_id: client,
				scope,
				include_granted_scopes: false,
				prompt: 'select_account',
				callback: (response) => {
					if (!response.error && response.access_token && response.scope === scope)
						resolve(response.access_token);
					else
						fail(
							response.error === 'access_denied'
								? 'Authorization denied'
								: response.access_token
									? 'Authorization scope mismatch'
									: 'Authorization failed'
						);
				},
				error_callback: () => fail('Authorization popup closed or blocked')
			})
			.requestAccessToken();
	});
}

function element<T extends HTMLElement>(name: string, type: new () => T) {
	const node = document.querySelector<T>(`#${name}`);
	if (!(node instanceof type)) throw Error('Missing control');
	return node;
}
const input = (name: string) => element(name, HTMLInputElement);
const controls = element('controls', HTMLFieldSetElement);
const result = element('result', HTMLOutputElement);

async function run(operation: 'create' | 'read' | 'absent' | 'remove' | 'recover') {
	controls.disabled = true;
	result.value = 'Waiting for authorization…';
	try {
		const writer = operation === 'read' || operation === 'absent' ? 'android' : 'web';
		const file = marker(input('nonce').value, writer);
		const client = input('client').value.trim();
		if (!client) throw new ProbeFailure('Missing client ID');
		const token = await authorize(client);
		const request = (url: string, init?: RequestInit) => {
			const headers = new Headers(init?.headers);
			headers.set('Authorization', `Bearer ${token}`);
			return fetch(url, {
				...init,
				headers,
				cache: 'no-store',
				credentials: 'omit',
				redirect: 'error'
			});
		};
		if (operation === 'create') input('web').value = await create(request, file);
		else {
			const recovered = await check(request, file, input(writer).value, operation);
			if (recovered) input('web').value = recovered;
		}
		result.value = `Succeeded (${operation})`;
	} catch (error) {
		const reason = error instanceof ProbeFailure ? error.message : 'Authorization failed';
		result.value = `Failed (${operation}). ${reason}`;
	} finally {
		controls.disabled = false;
	}
}

if (location.origin === 'http://localhost:8765' && window.top === window) {
	input('nonce').value = crypto.randomUUID().replaceAll('-', '');
	for (const operation of ['create', 'read', 'absent', 'remove', 'recover'] as const) {
		document.getElementById(operation)?.addEventListener('click', () => {
			void run(operation);
		});
	}
	const script = document.createElement('script');
	script.src = 'https://accounts.google.com/gsi/client';
	script.onload = () => {
		controls.disabled = false;
		result.value = 'Ready.';
	};
	script.onerror = () => {
		result.value = 'Google Identity Services unavailable.';
	};
	document.head.append(script);
}
