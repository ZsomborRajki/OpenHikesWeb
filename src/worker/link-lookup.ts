//
// One link, wherever its hike was shared from: this site's own bucket for
// Android, then CloudKit for iOS. The bucket is asked first because it is
// beside the Worker, and an id is only ever in one of the two: the bucket's
// are hashes of a key (`link-key.ts`), which CloudKit's random ones are not.
//

import type { Lookup } from './cloudkit-lookup.ts';

type LookUp = (id: string) => Promise<Lookup>;

/**
 * The first answer that found the hike. A link is only missing when both
 * places say so: with one of them out of reach, the hike may be there.
 */
export function lookingIn(stored: LookUp, cloudKit: LookUp): LookUp {
	return async (id) => {
		const own = await stored(id);
		if (own.found) return own;
		const shared = await cloudKit(id);
		const isMissing = !shared.found && shared.problem === 'notFound';
		return isMissing ? own : shared;
	};
}
