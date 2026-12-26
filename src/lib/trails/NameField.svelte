<script lang="ts">
	import type { Publications } from './published/nearby.svelte.ts';
	import { publicKey, type Listing } from './published/publication.ts';
	import Search from '@lucide/svelte/icons/search';
	import type { Coordinate } from '#lib/general/geodesy.ts';
	import {
		classifyName,
		classifyStop,
		matchHikes,
		type LocalHike,
		type Place,
		type ReadNames
	} from './name-search.ts';
	import type { TrailAddress } from './trail-address.ts';

	interface Option {
		key: string;
		name: string;
		hint: string;
		choose: (() => void) | null;
	}

	interface Props {
		publish?: (id: string, query: string) => void;
		publications?: Publications | undefined;
		read: ReadNames;
		center: Coordinate | undefined;
		local?: {
			hikes: readonly LocalHike[];
			start: () => void;
			open: (id: string, query: string) => void;
		};
		show: (place: Place) => void;
		open?: (trail: TrailAddress) => void;
	}

	let { publications, publish, read, center, local, show, open }: Props = $props();
	const id = $props.id();
	let input: HTMLInputElement;
	export function focus(previous?: string) {
		if (previous) text = previous;
		input.focus();
	}
	let text = $state('');
	let composing = $state(false);
	let expanded = $state(false);
	let selected = $state<string>();
	let answer = $state.raw<Awaited<ReturnType<ReadNames>>>();
	let published = $state.raw<Listing[]>();
	let incomplete = $state(false);
	let confirmed = $state(false);
	const label = $derived(
		local
			? 'Search My Hikes, trails and places'
			: open
				? 'Search trails and places'
				: 'Search for a place'
	);
	const query = $derived(open ? classifyName(text) : classifyStop(text));
	const results = $derived(typeof answer === 'object' ? answer : undefined);
	const groups = $derived([
		{
			title: 'My Hikes',
			rows:
				local && !(typeof query === 'object' && query.point)
					? matchHikes(local.hikes, text)
							.slice(0, 5)
							.map((hike) => ({
								key: 'hike-' + hike.id,
								name: hike.name,
								hint: '',
								choose: () => local.open(hike.id, text)
							}))
					: []
		},
		{
			title: 'Published Hikes',
			rows: (published ?? [])
				.filter((row) => publications?.blocks.allows(row))
				.map((row) => ({
					key: publicKey(row.id),
					name: row.title,
					hint: row.authorName,
					choose: () => publish?.(row.id, text)
				}))
		},
		{
			title: 'Trails',
			rows:
				(open ? results : undefined)?.trails.map((row) => ({
					key: 'trail-' + row.id,
					name: row.name,
					hint: location(row),
					choose: () => open?.({ relationId: row.relationId, coordinate: row })
				})) ?? []
		},
		{
			title: 'Places',
			rows:
				results?.places.map((row) => ({
					key: 'place-' + row.id,
					name: row.name,
					hint: row.kind + ' · ' + location(row),
					choose: () => show(row)
				})) ?? []
		},
		{
			title: 'Trail number',
			rows:
				typeof query === 'object' && query.explicit && !confirmed
					? [
							{
								key: 'number',
								name: query.explicit,
								hint: 'Search as a trail number',
								choose: null
							}
						]
					: []
		},
		{
			title: 'Coordinates',
			rows:
				typeof query === 'object' && query.point
					? [
							{
								key: 'coordinates',
								name: text.trim(),
								hint: open ? 'Show on map' : 'Use coordinates',
								choose: () => show({ ...query.point, name: open ? text.trim() : '' })
							}
						]
					: []
		}
	]);
	const rows = $derived(groups.flatMap<Option>((group) => group.rows));
	const visible = $derived(expanded && !composing && rows.length > 0);
	const active = $derived(visible ? rows.find((row) => optionId(row) === selected) : undefined);

	function location(point: Coordinate) {
		return point.latitude.toFixed(3) + ', ' + point.longitude.toFixed(3);
	}
	function optionId(row: Option) {
		return id + '-' + row.key;
	}

	// Read the latest center when the pause ends. A map movement alone
	// must never send another search.
	$effect(() => {
		if (!expanded || composing || typeof query !== 'object') return;
		const q = query.q ?? (confirmed ? query.explicit : undefined);
		if (!q) return;
		const request = new AbortController();
		const timer = setTimeout(() => {
			void read(q, center, request.signal).then((result) => {
				if (!request.signal.aborted) answer = result;
			});
		}, 300);
		return () => {
			clearTimeout(timer);
			request.abort();
		};
	});

	// A changed block list can reveal a later page. Repeat only the published
	// search, keeping the other groups and the focused field intact.
	$effect(() => {
		const source = publications;
		if (!source || !expanded || composing || typeof query !== 'object') return;
		const q = query.q ?? (confirmed ? query.explicit : undefined);
		if (!q || source.blocks.unreadable) return;
		const people = source.blocks.people;
		published = undefined;
		incomplete = false;
		const request = new AbortController();
		const timer = setTimeout(() => {
			void source
				.find(
					{ title: q },
					5,
					(row) => !people.some((person) => person.authorID === row.authorID),
					request.signal
				)
				.then((result) => {
					if (request.signal.aborted) return;
					published = result.items;
					incomplete = result.partial;
				})
				.catch(() => {
					if (!request.signal.aborted) incomplete = true;
				});
		}, 300);
		return () => {
			clearTimeout(timer);
			request.abort();
		};
	});

	function change(value: string) {
		if (value === text && !composing) return;
		confirmed = false;
		text = value;
		answer = undefined;
		published = undefined;
		incomplete = false;
		selected = undefined;
		expanded = !!value.trim();
	}

	function pick(row: Option) {
		if (!row.choose) {
			confirmed = true;
			selected = undefined;
			return;
		}
		row.choose();
		change('');
	}

	function shortcut(e: KeyboardEvent) {
		if (
			!open ||
			e.key !== '/' ||
			e.isComposing ||
			e.defaultPrevented ||
			e.ctrlKey ||
			e.metaKey ||
			e.altKey ||
			e.shiftKey
		)
			return;
		if (
			e.target instanceof Element &&
			e.target.closest('input, textarea, select, [contenteditable], [role="textbox"]')
		)
			return;
		e.preventDefault();
		input.focus();
		input.select();
	}

	function escapeClears() {
		return open !== undefined || text !== '';
	}
	function selectCurrent() {
		const row = selected ? active : rows[0];
		if (row) pick(row);
	}
	function key(e: KeyboardEvent) {
		// eslint-disable-next-line @typescript-eslint/no-deprecated -- WebKit can clear isComposing before the final IME Enter.
		if (e.isComposing || composing || e.keyCode === 229) return;
		if (e.key === 'Escape' && escapeClears()) {
			e.preventDefault();
			change('');
		} else if (e.key === 'Enter' && visible) {
			e.preventDefault();
			selectCurrent();
		} else if (visible && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
			e.preventDefault();
			move(e.key);
		}
	}

	function move(key: string) {
		const step = key === 'ArrowDown' ? 1 : -1;
		const current = active ? rows.indexOf(active) : step === 1 ? -1 : 0;
		const next = rows[(current + step + rows.length) % rows.length];
		if (next) {
			selected = optionId(next);
			document.getElementById(selected)?.scrollIntoView({ block: 'nearest' });
		}
	}
</script>

<svelte:window onkeydown={shortcut} />
<div class="field">
	<label>
		<Search size={18} aria-hidden="true" />
		<input
			bind:this={input}
			value={text}
			autocomplete="off"
			spellcheck="false"
			autocorrect="off"
			aria-label={label}
			placeholder={label}
			role="combobox"
			aria-keyshortcuts={open ? '/' : undefined}
			aria-autocomplete="list"
			aria-expanded={visible}
			aria-controls={visible ? id : undefined}
			aria-activedescendant={active ? selected : undefined}
			onfocus={() => local?.start()}
			oninput={(e) => change(e.currentTarget.value)}
			oncompositionstart={() => {
				composing = true;
			}}
			oncompositionend={(e) => {
				composing = false;
				if (document.activeElement === input) change(e.currentTarget.value);
			}}
			onkeydown={key}
			onblur={() => {
				composing = false;
				change('');
			}}
		/>
	</label>
	<div role="status">
		{#if expanded && !composing}
			{#if query === 'outside'}Those coordinates are outside the map.
			{:else if query === 'incomplete'}Enter latitude and longitude, like 47.63, 12.95.
			{:else if query === 'long'}Use up to eight words and 96 characters.
			{:else if query === 'short'}Type at least two letters or digits.
			{:else if answer === 'offline'}We couldn’t connect. Check your connection and try again.
			{:else if answer === 'unavailable'}Trail and place search is unavailable. Try again later.
			{:else if answer === 'limited'}Too many searches. Try again in a minute.
			{:else if visible}{rows.length}
				{rows.length === 1 ? 'result' : 'results'}. Use the arrow keys to choose.
			{:else if results && (!publications || published !== undefined || incomplete || publications.blocks.unreadable)}No
				matches. Try another name.
			{:else}Searching…{/if}{#if incomplete}
				Some published hikes may be missing.{/if}
		{/if}
	</div>
	{#if visible}
		<div role="listbox" aria-label="Search results" {id}>
			{#each groups as group (group.title)}
				{#if group.rows.length}
					<div role="group" aria-label={group.title}>
						<strong aria-hidden="true">{group.title}</strong>
						{#each group.rows as row (row)}
							<button
								type="button"
								role="option"
								tabindex="-1"
								aria-selected={active === row}
								id={optionId(row)}
								onmousedown={(e) => e.preventDefault()}
								onclick={() => pick(row)}
							>
								<bdi>{row.name}</bdi>
								{#if row.hint}<span>{row.hint}</span>{/if}
							</button>
						{/each}
					</div>
				{/if}
			{/each}
		</div>
	{/if}
</div>

<style>
	.field {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		background: var(--group);
		padding: 0 var(--space-3);
		border-radius: var(--radius-control);
	}

	input {
		min-width: 0;
		width: 100%;
		min-height: var(--tap-target);
		background: transparent;
		border: 0;
		font: var(--text-body);
		color: var(--label);
	}

	input::placeholder,
	span,
	[role='status'] {
		color: var(--secondary-label);
	}

	span,
	[role='status'] {
		font: var(--text-footnote);
	}

	[role='status']:not(:empty),
	strong {
		display: block;
		padding: var(--space-2);
	}

	[role='listbox'] {
		border-radius: var(--radius-control);
		background: var(--group);
	}

	button {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		width: 100%;
		min-height: var(--tap-target);
		padding: var(--space-2);
		text-align: left;
	}

	button:hover,
	button[aria-selected='true'] {
		background: var(--fill);
	}
</style>
