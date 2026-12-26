import * as z from 'zod/mini';

// A record is only checked. Discard validated copies and stop at the
// first bad batch instead of building half a million validation errors.
export function recordArray<T extends z.ZodMiniType>(schema: T) {
	const batch = z.array(schema);
	return z.custom<z.infer<T>[]>((values: unknown) => {
		if (!Array.isArray(values)) return false;
		for (let i = 0; i < values.length; i += 512) {
			if (!batch.safeParse(values.slice(i, i + 512)).success) return false;
		}
		return true;
	});
}
