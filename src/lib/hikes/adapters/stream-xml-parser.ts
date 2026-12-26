// Workers have no DOMParser. Feed the editor's DocumentReader as the
// elements arrive, keeping only the open path and the words it needs.
import { SaxesParser } from 'saxes';
import { DocumentReader, type XmlElement } from '../gpx/gpx-document.ts';
import type { StreamParser } from '../gpx/gpx-reader.ts';

interface Open extends XmlElement {
	textContent: string;
	included: boolean;
}
const large = new Error('tooLarge');
export const streamXmlParser: StreamParser = (text, limit) => {
	const reader = new DocumentReader();
	const parser = new SaxesParser({ xmlns: true });
	const stack: Open[] = [];
	let root: Open | undefined;
	let containers = 0;
	parser.on('doctype', () => {
		throw new Error('doctype');
	});
	parser.on('opentag', ({ local, uri, attributes }) => {
		if (stack.length >= 256) throw large;
		if ((local === 'trkseg' || local === 'trk' || local === 'rte') && ++containers > limit)
			throw large;
		const parent = stack.at(-1);
		const node: Open = {
			localName: local,
			namespaceURI: uri,
			children: [],
			textContent: '',
			getAttribute: (name) => attributes[name]?.value ?? null,
			included: !parent || (parent.included && uri === root?.namespaceURI)
		};
		root ??= node;
		stack.push(node);
		if (node.included) reader.start(node);
		if (reader.tooManyTracks) throw large;
	});
	function append(text: string) {
		const current = stack.at(-1);
		if (current) current.textContent += text;
	}
	parser.on('text', append);
	parser.on('cdata', append);
	parser.on('closetag', () => {
		const node = stack.pop();
		if (!node) return;
		if (node.included) reader.end(node, stack.at(-1));
		if (reader.pointCount > limit) throw large;
		append(node.textContent);
	});
	try {
		parser.write(text).close();
	} catch (error) {
		return { ok: false, problem: error === large ? 'tooLarge' : 'unreadable' };
	}
	if (root?.localName !== 'gpx') return { ok: false, problem: 'notGpx' };
	return { ok: true, document: reader.document };
};
