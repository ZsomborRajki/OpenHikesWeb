<script lang="ts">
	import type { Photo } from './media.ts';
	let { photo }: { photo: Photo } = $props();
</script>

<small>
	<bdi>{photo.author}</bdi> ·
	<a href={photo.licenseURL} target="_blank" rel="external noopener noreferrer">{photo.license}</a>
	· <a href={photo.page} target="_blank" rel="external noopener noreferrer">Wikimedia Commons</a>
</small>

<style>
	small {
		display: block;
		font: var(--text-footnote);
		overflow-wrap: anywhere;
	}

	a {
		color: inherit;
		text-decoration: underline;
	}
</style>
