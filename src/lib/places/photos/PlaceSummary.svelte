<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { Media, Summary } from './media.ts';
	import Credit from './Credit.svelte';
	import MediaRetry from './MediaRetry.svelte';

	const language = useLanguage();
	const t = $derived(language.text);
	let { closeId, id, media }: { closeId: string; id: string; media: Media } = $props();
	let summary = $state.raw<Summary>();
	let image = $state<string>();
	let failed = $state(false);
	let attempt = $state(0);
	$effect(() => {
		const controller = new AbortController();
		const { signal } = controller;
		let url: string | undefined;
		let stop: (() => void) | undefined;
		const q = id;
		if (!attempt) summary = undefined;
		failed = false;
		image = undefined;
		async function load() {
			try {
				const answer = await media.place(q, signal);
				signal.throwIfAborted();
				summary = answer;
				if (media.saveData()) return;
				failed = !!answer.photoIncomplete;
				if (!answer.photo) return;
				const file = await media.image(answer.photo.thumbnail, signal);
				if (signal.aborted || file === 'changed') return;
				url = URL.createObjectURL(file);
				image = url;
				stop = media.watch(answer.photo.thumbnail, () => {
					image = undefined;
					if (url) URL.revokeObjectURL(url);
				});
			} catch {
				if (!signal.aborted) failed = true;
			}
		}
		void load();
		return () => {
			controller.abort();
			stop?.();
			if (url) URL.revokeObjectURL(url);
		};
	});
</script>

{#if summary?.photo && image}
	<figure>
		<img
			src={image}
			alt={summary.photo.title}
			onerror={() => {
				image = undefined;
				failed = true;
			}}
		/>
		<figcaption><Credit photo={summary.photo} /></figcaption>
	</figure>
{/if}
{#if summary?.article}
	{const article = $derived(summary.article)}
	<div>
		<p lang={article.language} dir="auto">{article.extract}</p>
		<a href={article.url} target="_blank" rel="external noopener noreferrer">
			{#each t.wikipediaTitle.split('{title}') as part, i (i)}{#if i}<bdi>
						{article.title}
					</bdi>{/if}{part}{/each}
		</a>
		<small>
			{article.credit} ·
			<a href={article.licenseURL} target="_blank" rel="external noopener noreferrer">
				{article.license}
			</a>
		</small>
	</div>
{/if}
{#if failed}
	<p role="status">{t.partialWikimedia}</p>
	<MediaRetry
		{media}
		retry={() => {
			document.getElementById(closeId)?.focus();
			attempt++;
		}}
		label={t.retryWikimedia}
	/>
{/if}

<style>
	figure {
		margin: 0;
	}

	img {
		max-width: 100%;
		border-radius: var(--radius-control);
	}

	div,
	p {
		font: var(--text-subheadline);
		text-align: start;
		overflow-wrap: anywhere;
	}

	div {
		display: grid;
		gap: var(--space-2);
	}

	a {
		color: inherit;
		text-decoration: underline;
	}

	small {
		font: var(--text-footnote);
	}
</style>
