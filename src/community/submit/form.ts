import { digest } from '../intake/keys.ts';
import { inspect, photoPart, submit, withdraw, type Challenge, type Selection } from './device.ts';

import { routeFor, type Sample, type Library } from './selection.ts';

function find<T extends HTMLElement = HTMLElement>(selector: string, type?: new () => T) {
	const node = document.querySelector<T>(selector);
	if (!node || (type && !(node instanceof type))) throw new Error();
	return node;
}
const input = (id: string) => find('#' + id, HTMLInputElement);
const form = find('form', HTMLFormElement);
const source = find('#source', HTMLSelectElement);
const preview = find('#preview');
const choices = find('#choices');
const notes = find('#notes', HTMLTextAreaElement);
const photos = find('#photos');
const actions = find('#actions');
const state = find('#status');
const message = find('#error');
let selection: Selection | null = null;
const pictures: Awaited<ReturnType<typeof photoPart>>[] = [];

function clear() {
	for (const picture of pictures) URL.revokeObjectURL(picture.url);
	pictures.length = 0;
	choices.replaceChildren();
	photos.replaceChildren();
	find('#summary').textContent = '';
	selection = null;
}

async function run(action: () => Promise<void>, trigger?: HTMLElement) {
	const previous = trigger ?? document.activeElement;
	const wasHidden = preview.hidden;
	document
		.querySelectorAll('main>*:not(p,#cancel)')
		.forEach((element) => element.setAttribute('inert', ''));
	message.textContent = '';
	try {
		await action();
	} catch (error) {
		message.textContent =
			error instanceof Error && error.name === 'Error' && error.message
				? error.message
				: 'Couldn’t complete that step. Check your selection and try again.';
	} finally {
		document.querySelectorAll('[inert]').forEach((element) => element.removeAttribute('inert'));
		if (!preview.hidden && wasHidden) find('h2').focus();
		else if (previous instanceof HTMLElement && previous !== document.body) {
			if (!previous.closest('[hidden]')) previous.focus();
			else if (!actions.hidden) find('#refresh').focus();
			else input('credit').focus();
		}
	}
}

function show(value: 'notShared' | 'waiting' | 'published', known: boolean) {
	actions.hidden = !known;
	form.hidden = value !== 'notShared';
	preview.hidden = true;
	state.textContent = {
		notShared: 'Not shared',
		waiting: 'Waiting for review',
		published: 'Published'
	}[value];
	if (form.hidden) {
		clear();
		form.reset();
	}
}

async function refresh() {
	const progress = await inspect(source.value);
	show(progress?.state ?? 'notShared', progress !== null);
	if (progress?.missing)
		message.textContent =
			'Choose the same details and photographs to finish. Only missing parts will be sent.';
}

function includeNotes() {
	find('#note').hidden = !input('share-notes').checked;
}
function reset(item: Sample) {
	clear();
	form.reset();
	find('#include').hidden = !item.data;
	find('#line').hidden = !item.data;
	find('#line pre').textContent = JSON.stringify(
		routeFor(item, input('share-notes').checked),
		null,
		2
	);
	notes.value = item.notes;
	includeNotes();
	show('notShared', false);
	return refresh();
}

function field(title: string, control: HTMLInputElement) {
	const label = document.createElement('label');
	label.append(title, control);
	return label;
}
function numberInput(limit: number) {
	const control = document.createElement('input');
	control.type = 'number';
	control.min = String(-limit);
	control.max = String(limit);
	control.step = 'any';
	return control;
}

async function choose() {
	clear();
	const files = Array.from(input('pictures').files ?? []);
	if (files.length > 36) throw new Error('Choose at most 36 photographs.');
	try {
		for (const [index, file] of files.entries()) {
			const picture = await photoPart(file);
			pictures.push(picture);
			const image = new Image();
			image.src = picture.url;
			image.alt = 'Photograph ' + String(index + 1);
			const group = document.createElement('fieldset');
			const legend = document.createElement('legend');
			legend.textContent = image.alt;
			group.append(
				legend,
				image,
				field('Latitude (optional)', numberInput(90)),
				field('Longitude (optional)', numberInput(180))
			);
			choices.append(group);
		}
	} catch (error) {
		clear();
		throw error;
	}
}

function coordinate(index: number) {
	const controls = choices.children[index]?.querySelectorAll('input');
	const latitude = controls?.[0]?.value;
	const longitude = controls?.[1]?.value;
	if (!latitude && !longitude) return null;
	if (!latitude || !longitude)
		throw new Error('Enter both coordinates for a photograph or leave both blank.');
	return { latitude: Number(latitude), longitude: Number(longitude) };
}

function describeSelection(item: Sample) {
	const details = {
		authorName: input('credit').value.trim(),
		title: item.data ? item.title : null,
		day: item.day,
		listing: item.listing,
		notes: item.data && input('share-notes').checked ? notes.value.trim() || null : null,
		email: input('email').value.trim() || null
	};
	if (!details.authorName) throw new Error('Enter a credit name.');
	return details;
}
function summary(item: Sample, details: ReturnType<typeof describeSelection>, count: number) {
	find('#summary').textContent = [
		'Credit name · ' + details.authorName,
		'Day · ' + details.day,
		details.title
			? 'Title · ' + details.title
			: 'Add photographs to ' + item.title + ' (' + String(item.listing) + ')',
		'Notes · ' + (details.notes ?? 'None'),
		'Reply email (private) · ' + (details.email ?? 'None'),
		'Photographs · ' + String(count),
		item.data
			? 'Route and places\n' + JSON.stringify(routeFor(item, input('share-notes').checked), null, 2)
			: 'No route'
	].join('\n');
}
async function review(item: Sample) {
	if ((input('pictures').files?.length ?? 0) !== pictures.length)
		throw new Error('Choose your photos again.');
	if (!item.data && !pictures.length) throw new Error('Choose at least one photograph.');
	const parts = new Map<number, Uint8Array>();
	const line = item.data
		? new TextEncoder().encode(JSON.stringify(routeFor(item, input('share-notes').checked)))
		: null;
	if (line) parts.set(-1, line);
	const details = describeSelection(item);
	photos.replaceChildren();
	const selected = pictures.map(({ bytes, rawDigest, url }, index) => {
		parts.set(index, bytes);
		const image = new Image();
		image.src = url;
		image.alt = 'Selected photograph ' + String(index + 1);
		const pin = coordinate(index);
		const caption = document.createElement('p');
		caption.textContent = pin ? String(pin.latitude) + ', ' + String(pin.longitude) : 'No position';
		photos.append(image, caption);
		return { rawDigest, coordinate: pin };
	});
	selection = {
		manifest: {
			...details,
			kind: item.data ? 'hike' : 'photos',
			routeDigest: line ? await digest(line) : null,
			photos: selected
		},
		parts
	};
	summary(item, details, selected.length);
	preview.hidden = false;
	form.hidden = true;
}

async function send(challenge: Challenge) {
	if (!selection) throw new Error();
	const cancel = find('#cancel');
	const controller = new AbortController();
	cancel.onclick = () => controller.abort();
	cancel.hidden = false;
	cancel.focus();
	actions.hidden = false;
	try {
		const progress = await submit(source.value, selection, challenge, controller.signal);
		show(progress.state, true);
	} catch (error) {
		if (controller.signal.aborted)
			throw new Error('Sending stopped. Check status or withdraw.', { cause: error });
		throw error;
	} finally {
		cancel.hidden = true;
		cancel.onclick = null;
	}
}

export function mount(library: Library, challenge: Challenge) {
	const items = library.choices();
	for (const item of items)
		source.add(new Option((item.data ? 'Hike · ' : 'Photographs · ') + item.title, item.id));
	function current() {
		const item = items[source.selectedIndex];
		if (!item) throw new Error();
		return item;
	}
	source.onchange = () => void run(() => reset(current()));
	input('share-notes').onchange = () => {
		includeNotes();
		find('#line pre').textContent = JSON.stringify(
			routeFor(current(), input('share-notes').checked),
			null,
			2
		);
	};
	input('pictures').onchange = () => void run(choose, input('pictures'));
	form.onsubmit = (event) => {
		event.preventDefault();
		void run(() => review(current()));
	};
	find('#back').onclick = () => {
		preview.hidden = true;
		message.textContent = '';
		form.hidden = false;
		input('credit').focus();
	};
	find('#send').onclick = () => void run(() => send(challenge), find('#send'));
	find('#refresh').onclick = () => void run(refresh, find('#refresh'));
	find('#withdraw').onclick = () =>
		void run(async () => {
			await withdraw(source.value);
			await reset(current());
		}, find('#withdraw'));
	void run(() => reset(current()));
}
