import de from '#lib/general/catalogs/de.json' with { type: 'json' };
import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { placeElevation, placeFact } from './place-facts.ts';

describe('place facts', () => {
	it.each([
		['fee', 'YES', 'Ja'],
		['fee', 'no', 'Nein'],
		['drinking_water', 'yes', 'Als Trinkwasser kartiert'],
		['drinking_water', 'No', 'Nein'],
		['drinking_water', 'unknown', 'Unbekannt'],
		['drinking_water', 'conditional', 'Unter bestimmten Bedingungen'],
		['access', 'limited', 'Eingeschränkt'],
		['access', 'yes', 'Öffentlich'],
		['access', 'no', 'Kein Zutritt'],
		['access', 'private', 'Privat'],
		['access', 'permit', 'Genehmigung erforderlich'],
		['access', 'customers', 'Nur für Kunden'],
		['access', 'permissive', 'Vom Eigentümer bis auf Widerruf erlaubt']
	] as const)('translates %s=%s in its own context', (key, value, expected) => {
		expect(placeFact(de, key, value)).toBe(expected);
	});
	it('attributes drinking water to the map', () => {
		expect(placeFact(en, 'drinking_water', 'yes')).toBe('Mapped as drinkable');
	});
	it.each([
		['access', 'private;customers'],
		['access', '__proto__'],
		['access', 'constructor'],
		['drinking_water', 'yes;seasonal'],
		['drinking_water', 'untreated'],
		['fee', 'private'],
		['fee', 'Mo-Fr 8-16'],
		['fee', 'Kostenlos für Hallenbesucher'],
		['operator', 'Yes'],
		['description', 'limited']
	] as const)('keeps %s=%s as written', (key, value) => {
		expect(placeFact(de, key, value)).toBe(value);
	});
	it.each([
		['721 m', 721],
		[' -1.5m', -1.5],
		['682', 682],
		['721 ft', null],
		['m', null],
		['unknown', null]
	] as const)('reads %s only in meters', (value, meters) => {
		expect(placeElevation(value)).toBe(meters);
	});
});
