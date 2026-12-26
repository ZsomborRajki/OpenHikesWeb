// A restored history entry must pass Access again before displaying any upload.
window.addEventListener('pagehide', () => document.body.replaceChildren());
window.addEventListener('pageshow', (event) => {
	if (event.persisted) window.location.reload();
});
