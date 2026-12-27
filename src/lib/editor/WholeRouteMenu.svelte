<!--
	Whole Route: what is done to the whole line, in one menu, as the iOS app
	offers it (RouteStepsCard.swift:62-110). A row of the steps card that
	opens a menu under it, in the card, where nothing clips it.

	A menu button and its menu items, as a screen reader knows them: the
	arrow keys move through the items, Home and End go to either end, Escape
	closes it, and the focus goes back to the button once an item is chosen
	or the menu is closed. An item that does not apply is there, named by its
	label alone, and described by why, but does nothing.

	A press on the button while the menu is open closes it. The press keeps
	the focus where it is, on the item, as Safari keeps it off a button it
	clicks anyway: the focus leaving for nowhere would close the menu first,
	and the click would open it again.
-->
<script lang="ts" module>
	import type { LucideIcon } from '@lucide/svelte';

	/** One thing the menu offers: done when chosen, unless it carries a hint, which says why it does not apply. */
	export interface MenuItem {
		readonly label: string;
		readonly icon: LucideIcon;
		readonly hint?: string;
		readonly onselect: () => void;
	}
</script>

<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';

	import CircleEllipsis from '@lucide/svelte/icons/circle-ellipsis';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { tick } from 'svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		items: readonly MenuItem[];
		/** Whether nothing can be done just now. */
		unavailable: boolean;
		/** Whether what an item did is still under way. */
		busy: boolean;
	}

	let { items, unavailable, busy }: Props = $props();

	const id = $props.id();

	let open = $state(false);
	let button = $state<HTMLButtonElement>();
	let menu = $state<HTMLElement>();

	function itemElements(): HTMLElement[] {
		return [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
	}

	async function openMenu(at: 'first' | 'last'): Promise<void> {
		if (unavailable) return;
		open = true;
		await tick();
		const elements = itemElements();
		(at === 'first' ? elements.at(0) : elements.at(-1))?.focus();
	}

	function close(): void {
		open = false;
		button?.focus();
	}

	function onButtonKey(event: KeyboardEvent): void {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		void openMenu(event.key === 'ArrowDown' ? 'first' : 'last');
	}

	function onMenuKey(event: KeyboardEvent): void {
		const elements = itemElements();
		const at = elements.indexOf(document.activeElement as HTMLElement);
		const next: Readonly<Record<string, number>> = {
			ArrowDown: (at + 1) % elements.length,
			ArrowUp: (at - 1 + elements.length) % elements.length,
			Home: 0,
			End: elements.length - 1
		};
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
		} else if (event.key === 'Tab') {
			open = false;
		} else if (Object.hasOwn(next, event.key)) {
			event.preventDefault();
			elements[next[event.key] ?? 0]?.focus();
		}
	}

	function choose(item: MenuItem): void {
		if (item.hint !== undefined) return;
		close();
		item.onselect();
	}

	/** The focus gone somewhere outside the menu and its button closes it. */
	function onFocusOut(event: FocusEvent & { currentTarget: HTMLElement }): void {
		const to = event.relatedTarget;
		if (to instanceof Node && event.currentTarget.contains(to)) return;
		open = false;
	}
</script>

<li class="whole" onfocusout={onFocusOut}>
	<button
		bind:this={button}
		type="button"
		class="row"
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls="{id}-menu"
		aria-disabled={unavailable ? 'true' : undefined}
		onmousedown={(event) => {
			if (open) event.preventDefault();
		}}
		onclick={() => {
			if (open) close();
			else void openMenu('first');
		}}
		onkeydown={onButtonKey}
	>
		<CircleEllipsis size={20} aria-hidden="true" />
		<span class="label">{t.wholeRoute}</span>
		{#if busy}<span class="busy"><LoaderCircle size={18} aria-hidden="true" /></span>{/if}
	</button>
	{#if open}
		<!-- The keys are handled for the menu as a whole; each item is a button. -->
		<!-- svelte-ignore a11y_interactive_supports_focus -->
		<div
			bind:this={menu}
			id="{id}-menu"
			class="menu"
			role="menu"
			aria-label={t.wholeRoute}
			onkeydown={onMenuKey}
		>
			{#each items as item, index (item.label)}
				{const Icon = $derived(item.icon)}
				<button
					type="button"
					class="item"
					role="menuitem"
					tabindex="-1"
					aria-disabled={item.hint === undefined ? undefined : 'true'}
					aria-describedby={item.hint === undefined ? undefined : `${id}-hint-${String(index)}`}
					onclick={() => {
						choose(item);
					}}
				>
					<Icon size={18} aria-hidden="true" />
					<span class="item-text">
						<span>{item.label}</span>
						{#if item.hint !== undefined}
							<!-- Its description, and no part of its name. -->
							<span class="hint" id="{id}-hint-{index}" aria-hidden="true">{item.hint}</span>
						{/if}
					</span>
				</button>
			{/each}
		</div>
	{/if}
</li>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		width: 100%;
		min-height: var(--tap-target);
		padding: var(--space-2) var(--space-4);
		color: var(--accent);
		text-align: start;
	}

	.row[aria-disabled='true'] {
		opacity: 0.45;
		cursor: default;
	}

	.row:focus-visible {
		outline-offset: -3px;
	}

	.label {
		flex: 1;
		font: var(--text-body);
	}

	.busy {
		display: grid;
		color: var(--secondary-label);
		animation: turn 1s linear infinite;
	}

	@keyframes turn {
		to {
			transform: rotate(1turn);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.busy {
			animation: none;
		}
	}

	.menu {
		display: grid;
		padding: 0 0 var(--space-2) var(--space-6);
	}

	.item {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--tap-target);
		padding: var(--space-1) var(--space-4);
		border-radius: var(--radius-control);
		color: var(--label);
		text-align: start;
	}

	.item:focus-visible {
		outline-offset: -3px;
		background: var(--fill);
	}

	.item:hover:not([aria-disabled='true']) {
		background: var(--fill);
	}

	.item[aria-disabled='true'] {
		color: var(--secondary-label);
		cursor: default;
	}

	.item-text {
		display: grid;
		font: var(--text-body);
	}

	.hint {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}
</style>
