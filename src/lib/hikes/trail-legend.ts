import type { SacGrade, TrailDifficulty, TrailSurface } from '#lib/routing/trail-categories.ts';
import { gradeShade } from './route-shading.ts';
/** What a category is called, a note on what it means, and its color. */
export interface Presentation {
	readonly name: string;
	readonly summary: string;
	readonly color: string;
}

/** Gray is kept for the two ways of not knowing, faint where no trail is mapped at all. */
const UNKNOWN = 'var(--trail-unknown)';
const UNMAPPED = 'var(--trail-unmapped)';

export const SURFACES: Readonly<Record<TrailSurface, Presentation>> = {
	paved: {
		name: 'Paved',
		summary: 'Asphalt, concrete, paving stones',
		color: 'var(--trail-paved)'
	},
	gravel: {
		name: 'Gravel',
		summary: 'Gravel and compacted hardcore',
		color: 'var(--trail-gravel)'
	},
	ground: { name: 'Ground', summary: 'Dirt, grass, sand, mud', color: 'var(--trail-ground)' },
	rock: { name: 'Rock', summary: 'Bare rock and scree', color: 'var(--trail-rock)' },
	unknown: {
		name: 'Unknown',
		summary: 'Mapped trail, untagged surface',
		color: UNKNOWN
	},
	unmapped: {
		name: 'Not mapped',
		summary: 'No mapped trail nearby',
		color: UNMAPPED
	}
};

/** Each grade in its step of the scale the line is colored on, so a share reads as the line does. */
function shadeOf(grade: SacGrade): string {
	return `var(--route-shade-${gradeShade(grade)})`;
}

export const DIFFICULTIES: Readonly<Record<TrailDifficulty, Presentation>> = {
	hiking: { name: 'Hiking', summary: 'Marked path, gentle terrain', color: shadeOf('hiking') },
	mountain_hiking: {
		name: 'Mountain Hiking',
		summary: 'Steeper path, surefootedness helpful',
		color: shadeOf('mountain_hiking')
	},
	demanding_mountain_hiking: {
		name: 'Demanding Mountain Hiking',
		summary: 'Hands occasionally needed for balance',
		color: shadeOf('demanding_mountain_hiking')
	},
	alpine_hiking: {
		name: 'Alpine Hiking',
		summary: 'Broken terrain, hands used continuously',
		color: shadeOf('alpine_hiking')
	},
	demanding_alpine_hiking: {
		name: 'Demanding Alpine Hiking',
		summary: 'Exposed, technically demanding',
		color: shadeOf('demanding_alpine_hiking')
	},
	difficult_alpine_hiking: {
		name: 'Difficult Alpine Hiking',
		summary: 'Full mountaineering equipment required',
		color: shadeOf('difficult_alpine_hiking')
	},
	unknown: { name: 'Unknown', summary: 'Mapped trail, untagged difficulty', color: UNKNOWN },
	unmapped: { name: 'Not mapped', summary: 'No mapped trail nearby', color: UNMAPPED }
};
