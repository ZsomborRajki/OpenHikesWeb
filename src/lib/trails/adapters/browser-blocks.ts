const prefix = 'openhikes.blocked.';
export const browserBlocks = {
	read() {
		const storage = window.localStorage;
		return Object.keys(storage)
			.filter((key) => key.startsWith(prefix))
			.map((key) => {
				const value: unknown = JSON.parse(storage.getItem(key) ?? 'null');
				if (
					!value ||
					typeof value !== 'object' ||
					!('authorID' in value) ||
					value.authorID !== key.slice(prefix.length)
				)
					throw new Error('Invalid block');
				return value;
			});
	},
	write(id: string, value: string | null) {
		if (value === null) window.localStorage.removeItem(prefix + id);
		else window.localStorage.setItem(prefix + id, value);
	},
	watch(reload: () => void) {
		function changed(event: StorageEvent) {
			if (event.key === null || event.key.startsWith(prefix)) reload();
		}
		window.addEventListener('storage', changed);
		window.addEventListener('pageshow', reload);
		return () => {
			window.removeEventListener('storage', changed);
			window.removeEventListener('pageshow', reload);
		};
	}
};
