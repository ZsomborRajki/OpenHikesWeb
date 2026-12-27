// CommunityIdentity.curated and RouteTint.stable in the iOS app. The relation
// keeps its color across searches even when the list and its order change.
const HUE_STEPS = 3600n;
const SATURATION = 0.65;
const BRIGHTNESS = 0.85;

export function trailTint(relationId: number): string {
	// StableHasher.swift uses unsigned 64-bit FNV-1a. The key is all ASCII.
	let hash = 0xcbf29ce484222325n;
	for (const character of 'osm:r/' + String(relationId)) {
		hash = BigInt.asUintN(64, (hash ^ BigInt(character.charCodeAt(0))) * 0x100000001b3n);
	}
	const hue = Number(hash % HUE_STEPS) / Number(HUE_STEPS);

	// HSV to sRGB. Each channel follows the same ramp, two of the six
	// sectors apart, with red at its peak when the hue is zero.
	function channel(offset: number): string {
		const sector = (hue * 6 + offset) % 6;
		const dimming = Math.max(0, Math.min(sector, 4 - sector, 1));
		const value = BRIGHTNESS * (1 - SATURATION * dimming);
		return Math.round(255 * value)
			.toString(16)
			.padStart(2, '0');
	}
	return ('#' + channel(5) + channel(3) + channel(1)).toUpperCase();
}
