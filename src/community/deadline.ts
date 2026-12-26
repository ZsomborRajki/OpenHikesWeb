// A timeout does not cancel a storage request already in flight.
export async function beforeDeadline<T>(tasks: Promise<T>, deadline: AbortSignal) {
	const timeout = Promise.withResolvers<null>();
	const stop = () => timeout.resolve(null);
	if (deadline.aborted) stop();
	else deadline.addEventListener('abort', stop, { once: true });
	try {
		return await Promise.race([tasks, timeout.promise]);
	} finally {
		deadline.removeEventListener('abort', stop);
	}
}
