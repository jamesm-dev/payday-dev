<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import BrandMark from '#lib/brand/BrandMark.svelte';

	const path = $derived(page.url.pathname);
	/** The section a path belongs to: its own page and everything below it. */
	const within = (base: string) => path === base || path.startsWith(`${base}/`);
	const current = (on: boolean) => (on ? 'page' : undefined);

	/**
	 * On a phone, the tab bar holds Home, Bills, Goals and Loans, and "More" opens a drawer with the
	 * rest: Plan and Update (the owner's choice, 2026-12-07). A details element, so it opens without
	 * script; #lib/ui/menus.js closes it on Escape, on a tap beside it, and once a row is chosen, the
	 * way it closes the ⋮ menus, so none of that is in the home screen's first JavaScript.
	 */
	/** One of the drawer's sections is open: "More" shows as the current tab. */
	const inMore = $derived(within('/plan') || within('/checkin'));
</script>

{#snippet homeIcon()}
	<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
		<path d="M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-5h4v5" />
	</svg>
{/snippet}
{#snippet planIcon()}
	<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
		<path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4" />
	</svg>
{/snippet}
{#snippet updateIcon()}
	<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
		<circle cx="12" cy="12" r="9" />
		<path d="m8 12.5 3 3 5-6" />
	</svg>
{/snippet}
{#snippet billsIcon()}
	<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
		<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />
	</svg>
{/snippet}
{#snippet loansIcon()}
	<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
		<rect x="3" y="6" width="18" height="13" rx="2" />
		<path d="M3 10.5h18M7 15h4" />
	</svg>
{/snippet}
{#snippet goalsIcon()}
	<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
		<circle cx="12" cy="12" r="9" />
		<circle cx="12" cy="12" r="5" />
		<circle cx="12" cy="12" r="1" />
	</svg>
{/snippet}

<!-- A section: its icon over its name in the tab bar, beside it in the sidebar. -->
{#snippet tab(href: string, name: string, on: boolean, icon: Snippet)}
	<li>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- every caller passes a resolve()d href -->
		<a {href} aria-current={current(on)}>{@render icon()}<span class="label">{name}</span></a>
	</li>
{/snippet}

<!-- A row of the drawer: its icon, then its name over what the page is for. The name alone names
     the link; the rest describes it. -->
{#snippet row(id: string, href: string, name: string, what: string, on: boolean, icon: Snippet)}
	<li>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- every caller passes a resolve()d href -->
		<a {href} aria-current={current(on)} aria-labelledby={id} aria-describedby={`${id}-what`}>
			<span class="tile">{@render icon()}</span>
			<span class="words">
				<span class="name" {id}>{name}</span>
				<span class="what" id={`${id}-what`}>{what}</span>
			</span>
		</a>
	</li>
{/snippet}

<!--
	One landmark for every screen size. On a laptop, a left sidebar with every section. On a phone, a
	tab bar along the bottom with four of them and "More"; the list the other size uses is hidden, so
	each section is in the page once for a screen reader.
-->
<nav class="nav" aria-label="Main">
	<div class="inner">
		<a class="brand" href={resolve('/')}>
			<BrandMark />
			Payday
		</a>
		<ul class="links">
			{@render tab(resolve('/'), 'Home', path === '/', homeIcon)}
			{@render tab(resolve('/plan'), 'Plan', within('/plan'), planIcon)}
			{@render tab(resolve('/checkin'), 'Update', within('/checkin'), updateIcon)}
			{@render tab(resolve('/schedule'), 'Bills', within('/schedule'), billsIcon)}
			{@render tab(resolve('/loans'), 'Loans', within('/loans'), loansIcon)}
			{@render tab(resolve('/goals'), 'Goals', within('/goals'), goalsIcon)}
		</ul>
		<ul class="tabs">
			{@render tab(resolve('/'), 'Home', path === '/', homeIcon)}
			{@render tab(resolve('/schedule'), 'Bills', within('/schedule'), billsIcon)}
			<li>
				<!-- The middle tab: laid out like the others, on an orange shape rising out of the bar. -->
				<a class="goals" href={resolve('/goals')} aria-current={current(within('/goals'))}>
					<span class="arc"></span>{@render goalsIcon()}<span class="label">Goals</span>
				</a>
			</li>
			{@render tab(resolve('/loans'), 'Loans', within('/loans'), loansIcon)}
			<li>
				<details class="more">
					<summary class:here={inMore}>
						<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
							<path d="M4 7h16M4 12h16M4 17h16" />
						</svg>
						<span class="label">More</span>
					</summary>
					<!-- A tap beside the drawer closes it (menus.js); without script, a tap on More again does. -->
					<div class="scrim"></div>
					<ul class="drawer">
						{@render row(
							'more-plan',
							resolve('/plan'),
							'Plan',
							'What each paycheck pays, payday by payday',
							within('/plan'),
							planIcon
						)}
						{@render row(
							'more-update',
							resolve('/checkin'),
							'Update',
							'On payday, check your pay, balance and bills',
							within('/checkin'),
							updateIcon
						)}
					</ul>
				</details>
			</li>
		</ul>
		<a class="settings" href={resolve('/settings')} aria-current={current(within('/settings'))}>
			<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
				<circle cx="12" cy="12" r="3" />
				<path
					d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"
				/>
			</svg>
			<span>Settings</span>
		</a>
		<!-- The Security page's own sign-out action: ends this session only, then shows sign-in. -->
		<form class="signout" method="POST" action="/settings/security?/signout" data-leaves="signout">
			<button type="submit">
				<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
					<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" />
				</svg>
				<span>Sign out</span>
			</button>
		</form>
	</div>
</nav>

<style>
	/* Phones: a tab bar fixed to the bottom, clear of the home indicator. */
	.nav {
		position: fixed;
		right: 0;
		bottom: 0;
		left: 0;
		z-index: 10;
		box-sizing: border-box;
		padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
		background: color-mix(in srgb, var(--color-surface-2) 88%, transparent);
		backdrop-filter: blur(var(--space-4));
		border-top: 1px solid var(--color-border);
		/* Held still while the page changes under it (see the layout's view transition rules). */
		view-transition-name: app-nav;
	}

	.inner {
		display: block;
	}

	.brand,
	.settings,
	.signout {
		display: none;
	}

	.links a:hover,
	.tabs > li > a:hover,
	.more > summary:hover,
	.settings:hover,
	.signout button:hover {
		color: var(--color-text);
	}

	/* The sidebar's list is the laptop's; the phone has its own, with More. */
	.links {
		display: none;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tabs {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* The five tabs, and only them: the drawer's rows inside More have their own look below. */
	.tabs > li > a,
	.more > summary {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
		min-height: var(--nav-height);
		padding: var(--space-1);
		border-top: 2px solid transparent;
		color: var(--color-text-muted);
		font-size: var(--text-sm);
		text-decoration: none;
	}

	.icon {
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.tabs .label {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tabs > li > a[aria-current='page'],
	.more > summary.here {
		color: var(--color-accent);
		font-weight: 700;
	}

	.tabs > li > a[aria-current='page']:not(.goals),
	.more > summary.here {
		border-top-color: var(--color-accent);
	}

	/*
	 * Goals, the middle tab: its icon and its name the size and in the place of every other tab's, on
	 * an orange shape behind them, round at the top where it rises out of the bar (--nav-rise) and
	 * square at the bottom, which reaches the bar's foot (the phone's home-bar strip included). The
	 * icon sits about the middle of the round top. The tab keeps its own cell, so the five stay
	 * evenly spaced. Here, its name is bold, and that is all: no line, no ring (the owner's choice).
	 */
	.tabs > li > a.goals,
	.tabs > li > a.goals:hover,
	.tabs > li > a.goals[aria-current='page'] {
		position: relative;
		isolation: isolate;
		border-top-color: transparent;
		color: var(--color-on-accent);
	}

	.arc {
		--size: 4rem;
		position: absolute;
		z-index: -1;
		top: calc(-1 * var(--nav-rise));
		bottom: calc(-1 * env(safe-area-inset-bottom, 0px));
		left: 50%;
		width: var(--size);
		margin-left: calc(var(--size) / -2);
		border-radius: calc(var(--size) / 2) calc(var(--size) / 2) 0 0;
		background: var(--color-accent);
		box-shadow: 0 var(--space-1) var(--space-3) rgb(0 0 0 / 0.35);
	}

	.goals:hover .arc {
		background: color-mix(in srgb, var(--color-accent) 88%, var(--color-text));
	}

	/* Focus from the keyboard: a ring around the shape, which covers the tab's own. */
	.tabs .goals:focus-visible {
		outline: none;
	}

	.goals:focus-visible .arc {
		outline: 2px solid var(--color-text);
		outline-offset: 3px;
	}

	a:focus-visible,
	.more > summary:focus-visible,
	.signout button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: -2px;
	}

	/* More: a tab like the others, that opens the drawer. */
	.more > summary {
		cursor: pointer;
		list-style: none;
	}

	.more > summary::-webkit-details-marker {
		display: none;
	}

	.more[open] > summary {
		color: var(--color-text);
	}

	/*
	 * The drawer: a sheet just above the tab bar, the page dimmed behind it and the tab bar left as it
	 * is, so More closes it again. Placed against the bar itself (its blur makes it the drawer's
	 * containing block).
	 */
	.scrim {
		position: absolute;
		right: 0;
		bottom: 100%;
		left: 0;
		height: 100vh;
		background: color-mix(in srgb, var(--color-bg) 70%, transparent);
	}

	.drawer {
		position: absolute;
		right: 0;
		bottom: 100%;
		left: 0;
		margin: 0;
		padding: var(--space-3) env(safe-area-inset-right) var(--space-3) env(safe-area-inset-left);
		list-style: none;
		background: var(--color-surface);
		border-top: 1px solid var(--color-border);
		border-radius: var(--radius-4) var(--radius-4) 0 0;
	}

	.more[open] .drawer {
		animation: drawer-in var(--motion-base) var(--ease-out) both;
	}

	@keyframes drawer-in {
		from {
			transform: translateY(var(--space-4));
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.more[open] .drawer {
			animation: none;
		}
	}

	/* A row: the icon in a tile at the left, then the page's name over what it is for. */
	.drawer a {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: var(--space-4);
		box-sizing: border-box;
		min-height: var(--control-height);
		padding: var(--space-3) var(--space-5);
		color: var(--color-text);
		text-align: left;
		text-decoration: none;
	}

	.drawer a:hover,
	.drawer a:active {
		background: var(--color-surface-2);
	}

	.tile {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--space-10);
		height: var(--space-10);
		border-radius: var(--radius-2);
		background: var(--color-surface-2);
		color: var(--color-text-muted);
	}

	.words {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		min-width: 0;
	}

	.name {
		font-weight: 600;
	}

	.what {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}

	.drawer a[aria-current='page'] .name,
	.drawer a[aria-current='page'] .tile {
		color: var(--color-accent);
	}

	/* Wider screens: a sidebar down the left edge, the brand at the top, Settings at the bottom. */
	@media (min-width: 48rem) {
		.nav {
			top: 0;
			right: auto;
			width: var(--nav-width);
			padding: 0;
			background: color-mix(in srgb, var(--color-surface) 80%, transparent);
			border-top: 0;
			border-right: 1px solid var(--color-border);
		}

		.inner {
			display: flex;
			flex-direction: column;
			box-sizing: border-box;
			height: 100%;
			padding: var(--space-4) 0;
		}

		.brand {
			display: flex;
			align-items: center;
			gap: var(--space-2);
			margin-bottom: var(--space-6);
			padding: 0 var(--space-6);
			color: var(--color-text);
			font-weight: 600;
			font-size: var(--text-lg);
			text-decoration: none;
		}

		.links {
			display: flex;
			flex-direction: column;
		}

		.tabs {
			display: none;
		}

		.links a {
			box-sizing: border-box;
			display: flex;
			align-items: center;
			color: var(--color-text-muted);
			text-decoration: none;
		}

		.links a,
		.settings {
			flex-direction: row;
			justify-content: flex-start;
			gap: var(--space-3);
			min-height: var(--space-12);
			padding: 0 var(--space-6);
			border-top: 0;
			border-left: 4px solid transparent;
			font-size: var(--text-base);
		}

		.settings {
			display: flex;
			align-items: center;
			box-sizing: border-box;
			margin-top: auto;
			border-top: 1px solid var(--color-border);
			color: var(--color-text-muted);
			text-decoration: none;
		}

		.signout {
			display: block;
			margin: 0;
		}

		/* A button that reads as one more row of the sidebar. */
		.signout button {
			display: flex;
			align-items: center;
			gap: var(--space-3);
			box-sizing: border-box;
			width: 100%;
			min-height: var(--space-12);
			padding: 0 var(--space-6);
			border: 0;
			border-left: 4px solid transparent;
			background: none;
			color: var(--color-text-muted);
			font: inherit;
			font-size: var(--text-base);
			cursor: pointer;
		}

		.links a[aria-current='page'],
		.settings[aria-current='page'] {
			border-left-color: var(--color-accent);
			border-top-color: var(--color-border);
			color: var(--color-accent);
			font-weight: 700;
		}

		.links a[aria-current='page'] {
			border-top-color: transparent;
		}
	}

	@media print {
		.nav {
			display: none;
		}
	}
</style>
