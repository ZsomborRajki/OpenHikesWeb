import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, difficultyOf, isSurveyed, SURFACES, surfaceOf } from './trail-categories.ts';

describe('trail categories', () => {
	it.each([
		['asphalt', 'paved'],
		['concrete:plates', 'paved'],
		['paving_stones', 'paved'],
		['sett', 'paved'],
		['wood', 'paved'],
		['gravel', 'gravel'],
		['fine_gravel', 'gravel'],
		['compacted', 'gravel'],
		['pebblestone', 'gravel'],
		['ground', 'ground'],
		['dirt', 'ground'],
		['grass', 'ground'],
		['sand', 'ground'],
		['unpaved', 'ground'],
		['rock', 'rock'],
		['scree', 'rock'],
		['stepping_stones', 'rock']
	])('reads a surface of %s as %s', (surface, category) => {
		expect(surfaceOf({ surface })).toBe(category);
	});

	it('reads a way that changes surface partway by its first value', () => {
		expect(surfaceOf({ surface: 'gravel;dirt' })).toBe('gravel');
		expect(surfaceOf({ surface: 'asphalt;gravel;wood' })).toBe('paved');
		expect(surfaceOf({ surface: ';rock' })).toBe('rock');
	});

	it('reads a surface whatever its case and the white space around it', () => {
		expect(surfaceOf({ surface: '  Asphalt ' })).toBe('paved');
		expect(surfaceOf({ surface: 'FINE_GRAVEL' })).toBe('gravel');
	});

	it.each([
		['a surface this build does not know', { surface: 'moon_dust' }],
		['no surface', {}],
		['an empty surface', { surface: '' }],
		['a surface of nothing but separators', { surface: ';;' }]
	])('reads %s as unknown, not wrong', (_, tags) => {
		expect(surfaceOf(tags)).toBe('unknown');
	});

	it('asks the tracktype only for a way with no surface it knows', () => {
		expect(surfaceOf({ tracktype: 'grade1' })).toBe('paved');
		expect(surfaceOf({ tracktype: 'grade2' })).toBe('gravel');
		expect(surfaceOf({ tracktype: 'grade3' })).toBe('gravel');
		expect(surfaceOf({ tracktype: 'grade4' })).toBe('ground');
		expect(surfaceOf({ tracktype: ' Grade5' })).toBe('ground');
		expect(surfaceOf({ surface: 'ground', tracktype: 'grade1' })).toBe('ground');
		expect(surfaceOf({ surface: 'moon_dust', tracktype: 'grade1' })).toBe('paved');
		expect(surfaceOf({ tracktype: 'grade9' })).toBe('unknown');
	});

	it.each([
		'hiking',
		'mountain_hiking',
		'demanding_mountain_hiking',
		'alpine_hiking',
		'demanding_alpine_hiking',
		'difficult_alpine_hiking'
	])('reads a SAC scale of %s as that grade', (sacScale) => {
		expect(difficultyOf({ sacScale })).toBe(sacScale);
	});

	it('reads a SAC scale whatever its case and the white space around it', () => {
		expect(difficultyOf({ sacScale: ' Alpine_Hiking\n' })).toBe('alpine_hiking');
	});

	it.each([
		['no SAC scale', {}],
		['two grades at once', { sacScale: 'hiking;mountain_hiking' }],
		['a grade this build does not know', { sacScale: 'T3' }],
		['the word unknown', { sacScale: 'unknown' }],
		['an empty grade', { sacScale: '' }]
	])('reads %s as unknown', (_, tags) => {
		expect(difficultyOf(tags)).toBe('unknown');
	});

	it('counts only what OpenStreetMap was asked about and answered as surveyed', () => {
		expect(SURFACES.filter((surface) => isSurveyed(surface))).toEqual([
			'paved',
			'gravel',
			'ground',
			'rock'
		]);
		expect(DIFFICULTIES.filter((difficulty) => isSurveyed(difficulty))).toHaveLength(6);
		expect(isSurveyed('unknown')).toBe(false);
		expect(isSurveyed('unmapped')).toBe(false);
	});
});
