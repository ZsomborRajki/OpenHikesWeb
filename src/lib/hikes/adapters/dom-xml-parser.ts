//
// The browser's XML parser, as the GPX reader's `XmlParser`: the one user of
// DOMParser, handed the class so a suite can hand it jsdom's. A document the
// parser could not read comes back with an error element in it, the
// browser's own: Firefox and jsdom make it the root, in Mozilla's namespace,
// and WebKit and Blink put one inside the root, in XHTML's. A GPX file's own
// elements are in neither.
//

import type { XmlParser } from '../gpx/gpx-reader.ts';

const PARSER_ERRORS = [
	'http://www.mozilla.org/newlayout/xml/parsererror.xml',
	'http://www.w3.org/1999/xhtml'
];

/** An `XmlParser` reading with `Parser`, the browser's DOMParser. */
export function domXmlParser(Parser: typeof DOMParser): XmlParser {
	return (text) => {
		const document = new Parser().parseFromString(text, 'application/xml');
		const isBroken = PARSER_ERRORS.some(
			(namespace) => document.getElementsByTagNameNS(namespace, 'parsererror').length > 0
		);
		return isBroken ? null : document.documentElement;
	};
}
