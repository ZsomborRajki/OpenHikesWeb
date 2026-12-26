import type { MapLine } from '../map-surface.ts';
import { pathData, type Viewport } from './sketch-projection.ts';

export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const PATTERN_CLASSES: Readonly<Record<MapLine['pattern'], string>> = {
	solid: 'sketch-line-solid',
	longDashes: 'sketch-line-long-dashes',
	shortDashes: 'sketch-line-short-dashes'
};

/** A route's casing, its stroke in its pattern, and the stretches drawn over it. */
export function routePaths(line: MapLine, viewport: Viewport): SVGPathElement[] {
	const outline = pathData(line.pieces, viewport);
	const shaded = line.stretches.length > 0;
	const stroke = path(outline, `sketch-line ${PATTERN_CLASSES[line.pattern]}`);
	if (line.emphasized) stroke.style.stroke = 'var(--map-emphasis)';
	else if (line.color !== null) stroke.style.stroke = line.color;
	const stretches = line.stretches.map(({ shade, coordinates }) =>
		path(pathData([coordinates], viewport), `sketch-stretch sketch-shade-${shade}`)
	);
	const casing = path(outline, shaded ? 'sketch-casing sketch-casing-shaded' : 'sketch-casing');
	return [casing, stroke, ...stretches];
}

export function path(data: string, className: string): SVGPathElement {
	const created = document.createElementNS(SVG_NAMESPACE, 'path');
	created.setAttribute('d', data);
	created.setAttribute('class', className);
	return created;
}
