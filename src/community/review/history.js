// A restored history entry must pass Access again before displaying any upload.
window.addEventListener('pagehide', () => document.body.replaceChildren());
window.addEventListener('pageshow', (event) => {
	if (event.persisted) window.location.reload();
});

const publish = document.getElementById('publish');
if (publish instanceof HTMLButtonElement) {
	Promise.all(Array.from(document.images, (image) => image.decode())).then(
		() => {
			publish.disabled = false;
		},
		() => {
			document.getElementById('missing')?.removeAttribute('hidden');
		}
	);
}
