// Take all handles before the drop event loses access. Directory readers
// can return a partial page even when another hundred entries follow.
export async function droppedFiles(data: DataTransfer, signal: AbortSignal) {
	const files: File[] = [];
	const refused: string[] = [];
	const entries: FileSystemEntry[] = [];
	for (const item of data.items) {
		if (item.kind !== 'file') continue;
		const entry = item.webkitGetAsEntry();
		if (entry) entries.push(entry);
		else {
			const file = item.getAsFile();
			if (file) files.push(file);
			else refused.push('File');
		}
	}
	if (!entries.length && !files.length) for (const file of data.files) files.push(file);
	for (const entry of entries) {
		if (signal.aborted) break;
		try {
			if (entry.isDirectory) {
				await children(entry as FileSystemDirectoryEntry, entries, signal);
			} else {
				files.push(
					await new Promise<File>((resolve, reject) =>
						(entry as FileSystemFileEntry).file(resolve, reject)
					)
				);
			}
		} catch {
			refused.push(entry.name);
		}
	}
	return { files, refused };
}

async function children(
	entry: FileSystemDirectoryEntry,
	entries: FileSystemEntry[],
	signal: AbortSignal
) {
	const reader = entry.createReader();
	while (!signal.aborted) {
		const page = await new Promise<FileSystemEntry[]>((resolve, reject) =>
			reader.readEntries(resolve, reject)
		);
		if (!page.length) break;
		for (const child of page) entries.push(child);
	}
}
