import type { Label } from '#lib/general/catalog.ts';
import type { SacGrade, TrailDifficulty, TrailSurface } from '#lib/routing/trail-categories.ts';
import { gradeShade } from './route-shading.ts';
/** What a category is called, a note on what it means, and its color. */
export interface Presentation {
	readonly name: Label;
	readonly summary: Label;
	readonly color: string;
}

/** Gray is kept for the two ways of not knowing, faint where no trail is mapped at all. */
const UNKNOWN = 'var(--trail-unknown)';
const UNMAPPED = 'var(--trail-unmapped)';

export const SURFACES: Readonly<Record<TrailSurface, Presentation>> = {
	paved: {
		name: 'paved',
		summary: 'pavedSummary',
		color: 'var(--trail-paved)'
	},
	gravel: {
		name: 'gravel',
		summary: 'gravelSummary',
		color: 'var(--trail-gravel)'
	},
	ground: { name: 'ground', summary: 'groundSummary', color: 'var(--trail-ground)' },
	rock: { name: 'rock', summary: 'rockSummary', color: 'var(--trail-rock)' },
	unknown: {
		name: 'unknown',
		summary: 'noSurface',
		color: UNKNOWN
	},
	unmapped: {
		name: 'unmapped',
		summary: 'unmappedSummary',
		color: UNMAPPED
	}
};

/** Each grade in its step of the scale the line is colored on, so a share reads as the line does. */
function shadeOf(grade: SacGrade): string {
	return `var(--route-shade-${gradeShade(grade)})`;
}

export const DIFFICULTIES: Readonly<Record<TrailDifficulty, Presentation>> = {
	hiking: { name: 'hiking', summary: 'hikingSummary', color: shadeOf('hiking') },
	mountain_hiking: {
		name: 'mountainHiking',
		summary: 'mountainSummary',
		color: shadeOf('mountain_hiking')
	},
	demanding_mountain_hiking: {
		name: 'demandingMountainHiking',
		summary: 'demandingMountainSummary',
		color: shadeOf('demanding_mountain_hiking')
	},
	alpine_hiking: {
		name: 'alpineHiking',
		summary: 'alpineSummary',
		color: shadeOf('alpine_hiking')
	},
	demanding_alpine_hiking: {
		name: 'demandingAlpineHiking',
		summary: 'demandingAlpineSummary',
		color: shadeOf('demanding_alpine_hiking')
	},
	difficult_alpine_hiking: {
		name: 'difficultAlpineHiking',
		summary: 'difficultAlpineSummary',
		color: shadeOf('difficult_alpine_hiking')
	},
	unknown: { name: 'unknown', summary: 'noDifficulty', color: UNKNOWN },
	unmapped: { name: 'unmapped', summary: 'unmappedSummary', color: UNMAPPED }
};
