import { onTestFinished } from 'vitest';
import { reader } from '../reader/reader.fixtures.ts';
import { demo, submit } from './review.fixtures.ts';
import { upload } from './upload.ts';
import { review } from './worker.ts';

export const origin = 'https://review.invalid';
export async function setup() {
	const local = await demo(origin);
	const api = await reader(false);
	onTestFinished(() => {
		local.close();
	});
	const { env, stage } = local;
	env.alert = () => undefined;
	env.db = api.env.db;
	env.files = api.env.files;
	api.db.function('unixepoch', () => stage.clock.time);
	api.edge.now = () => stage.clock.time;
	api.env.now = () => stage.clock.time;
	const get = (path: string) => local.handle(new Request(origin + path));
	async function post(path: string, body = '', sub = 'first', from = origin) {
		return review(
			new Request(origin + path, {
				method: 'POST',
				headers: {
					Origin: from,
					'Content-Type': 'application/x-www-form-urlencoded',
					'Content-Length': String(body.length),
					'Cf-Access-Jwt-Assertion': await local.sign({ sub })
				},
				...(body ? { body } : {})
			}),
			env
		);
	}
	async function add(listing: string | null = null) {
		const s = await submit(stage, listing);
		const { proof } = await upload(env, s.id);
		const data = 'proof=' + proof + '&photo=1' + (listing ? '' : '&title=New+ridge');
		const publish = (sub = 'first') => post(s.path + '/publish', data, sub);
		const decline = () => post(s.path + '/decline', 'proof=' + proof);
		const status = async (method = 'GET'): Promise<unknown> => (await s.call(method)).json();
		return { ...s, proof, data, publish, decline, status };
	}
	return { ...local, api, get, post, add };
}
