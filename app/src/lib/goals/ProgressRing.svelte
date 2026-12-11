<script lang="ts">
	import { savedLabel } from './words.ts';

	/**
	 * A progress ring drawn as SVG on the server: it needs no script. `percent` is a whole number from 0
	 * to 100 (the engine gives 100 only when the goal is met). The number is written in the middle and
	 * the whole ring is named for a screen reader, so the colour is never the only signal.
	 */
	let { percent, size = 'small' }: { percent: number; size?: 'small' | 'large' } = $props();
	const shown = $derived(Math.max(0, Math.min(100, Math.round(percent))));
</script>

<svg
	class="ring {size}"
	class:met={shown === 100}
	viewBox="0 0 44 44"
	role="img"
	aria-label={savedLabel(shown)}
	data-testid="ring"
	data-percent={shown}
>
	<circle class="track" cx="22" cy="22" r="18" pathLength="100" />
	{#if shown > 0}
		<circle
			class="arc"
			cx="22"
			cy="22"
			r="18"
			pathLength="100"
			stroke-dasharray="{shown} 100"
			transform="rotate(-90 22 22)"
		/>
	{/if}
	<text class="percent" x="22" y="22" text-anchor="middle" dominant-baseline="central"
		>{shown}%</text
	>
</svg>

<style>
	.ring {
		flex: none;
		display: block;
	}

	.small {
		width: 4rem;
		height: 4rem;
	}

	.large {
		width: 10rem;
		height: 10rem;
	}

	circle {
		fill: none;
		stroke-width: 4;
	}

	.track {
		stroke: var(--color-border);
	}

	.arc {
		stroke: var(--color-accent);
		stroke-linecap: butt;
	}

	.met .arc {
		stroke: var(--color-success);
	}

	.percent {
		fill: var(--color-text);
		font-family: var(--font-body);
		font-size: 10px;
		font-weight: 700;
	}
</style>
