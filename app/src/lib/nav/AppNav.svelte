<script lang="ts" module>
	import { resolve } from '$app/paths';

	/** One section of the app: its address, its name, and its icon's outline (an SVG path). */
	export type NavLink = { href: string; label: string; icon: string };

	/** The sections, in order. Home is current on `/` only; any other is current on the pages below it. */
	export const LINKS: NavLink[] = [
		{ href: resolve('/'), label: 'Home', icon: 'M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-5h4v5' },
		{ href: resolve('/plan'), label: 'Plan', icon: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4' },
		{
			href: resolve('/checkin'),
			label: 'Update',
			icon: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M8 12.5l3 3 5-6'
		},
		{
			href: resolve('/schedule'),
			label: 'Bills',
			icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6'
		},
		{
			href: resolve('/loans'),
			label: 'Loans',
			icon: 'M5 6h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM3 10.5h18M7 15h4'
		}
	];

	/** A phone's tab bar holds five. With more sections, four and a More tab that lists the rest. */
	export const MAX_TABS = 5;
</script>

<script lang="ts">
	import { page } from '$app/state';
	import BrandMark from '#lib/brand/BrandMark.svelte';

	let { links = LINKS }: { links?: NavLink[] } = $props();

	const path = $derived(page.url.pathname);
	/** The section a path belongs to: its own page and everything below it. */
	const within = (base: string) => path === base || path.startsWith(`${base}/`);
	const isCurrent = (link: NavLink) =>
		link.href === resolve('/') ? path === link.href : within(link.href);
	const current = (on: boolean) => (on ? 'page' : undefined);

	/** On a phone: the sections past the fourth go behind More, when they do not all fit. */
	const overflow = $derived(links.length > MAX_TABS);
	const tabs = $derived(overflow ? MAX_TABS - 1 : links.length);
	const more = $derived(overflow ? links.slice(tabs) : []);
</script>

{#snippet icon(d: string)}
	<svg class="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path {d} /></svg>
{/snippet}

<!-- One landmark for every screen size: CSS makes it a left sidebar on a laptop and a tab bar on a phone. -->
<nav class="nav" aria-label="Main">
	<div class="inner">
		<a class="brand" href={resolve('/')}>
			<BrandMark />
			Payday
		</a>
		<ul class="links">
			{#each links as link, i (link.href)}
				<!-- Past the fourth, on a phone, a section is in More instead; a laptop shows them all. -->
				<li class:behind-more={i >= tabs}>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- every href in LINKS is resolve()d -->
					<a href={link.href} aria-current={current(isCurrent(link))}>
						{@render icon(link.icon)}
						<span>{link.label}</span>
					</a>
				</li>
			{/each}
			{#if overflow}
				<!--
					More: a <details>, so it opens with no script at all (many pages send none), from the
					keyboard too. #lib/ui/menus.js adds Escape and closing on a choice. Open, the sheet rises
					above the tab bar, and the dimmed page around it is the More tab's own: a tap on it
					closes the sheet, without reaching the page underneath.
				-->
				<li class="more-tab">
					<details class="nav-more">
						<summary class:current={more.some(isCurrent)}>
							{@render icon('M4 7h16M4 12h16M4 17h16')}
							<span>More</span>
						</summary>
						<div class="sheet" data-testid="more-sheet">
							<ul>
								{#each more as link (link.href)}
									<li>
										<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- every href in LINKS is resolve()d -->
										<a href={link.href} aria-current={current(isCurrent(link))}>
											{@render icon(link.icon)}
											<span>{link.label}</span>
										</a>
									</li>
								{/each}
							</ul>
						</div>
					</details>
				</li>
			{/if}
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
	.settings:hover,
	.signout button:hover {
		color: var(--color-text);
	}

	/*
	 * One equal column per tab shown: the sections, or four and More. A column count from the page
	 * would need an inline style, which the site's content security policy refuses.
	 */
	.links {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.links .behind-more {
		display: none;
	}

	.links a,
	.nav-more summary {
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

	.links span,
	.nav-more summary span {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.links a[aria-current='page'],
	.nav-more summary.current {
		border-top-color: var(--color-accent);
		color: var(--color-accent);
		font-weight: 700;
	}

	/* More: a tab like the others; open, it reads as pressed. */
	.nav-more summary {
		list-style: none;
		cursor: pointer;
	}

	.nav-more summary::-webkit-details-marker {
		display: none;
	}

	.nav-more summary:hover,
	.nav-more[open] summary {
		color: var(--color-text);
	}

	/*
	 * The dimmed page above the tab bar, drawn by the More tab itself, so tapping it closes the sheet
	 * with no script and never reaches the page underneath. The nav is the containing block, so
	 * "above the bar" is bottom: 100% of it.
	 */
	.nav-more summary::before {
		content: '';
		position: absolute;
		right: 0;
		bottom: 100%;
		left: 0;
		height: 100dvh;
		background: color-mix(in srgb, var(--color-bg) 70%, transparent);
		cursor: default;
		opacity: 0;
		visibility: hidden;
	}

	.nav-more[open] summary::before {
		opacity: 1;
		visibility: visible;
	}

	/* The sheet: along the top of the tab bar, the width of the screen, rounded at the top. */
	.sheet {
		position: absolute;
		right: 0;
		bottom: 100%;
		left: 0;
		z-index: 1;
		box-sizing: border-box;
		max-height: calc(100dvh - var(--nav-height) - var(--space-8));
		overflow-y: auto;
		padding: var(--space-2) env(safe-area-inset-right) var(--space-2) env(safe-area-inset-left);
		border: 1px solid var(--color-border);
		border-bottom: 0;
		border-radius: var(--radius-4) var(--radius-4) 0 0;
		background: var(--color-surface);
	}

	.sheet ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.sheet a {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--space-12);
		padding: 0 var(--space-6);
		border-left: 4px solid transparent;
		color: var(--color-text);
		font-size: var(--text-base);
		text-decoration: none;
	}

	.sheet a:hover {
		background: var(--color-surface-2);
	}

	.sheet a[aria-current='page'] {
		border-left-color: var(--color-accent);
		color: var(--color-accent);
		font-weight: 700;
	}

	/* It rises from the tab bar and sinks back into it; the page dims and clears with it. */
	@media (prefers-reduced-motion: no-preference) {
		/* Closing keeps the sheet on screen until it has gone. */
		.nav-more::details-content {
			transition: content-visibility var(--motion-base) allow-discrete;
		}

		.sheet,
		.nav-more summary::before {
			transition:
				transform var(--motion-base) var(--ease-out),
				opacity var(--motion-base) var(--ease-out),
				visibility var(--motion-base) allow-discrete;
		}

		.nav-more:not([open]) .sheet {
			transform: translateY(var(--space-6));
			opacity: 0;
		}

		@starting-style {
			.nav-more[open] .sheet {
				transform: translateY(var(--space-6));
				opacity: 0;
			}

			.nav-more[open] summary::before {
				opacity: 0;
			}
		}
	}

	a:focus-visible,
	.nav-more summary:focus-visible,
	.signout button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: -2px;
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

		/* The sidebar has room for every section: none goes behind More. */
		.links .behind-more {
			display: list-item;
		}

		.more-tab {
			display: none;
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
