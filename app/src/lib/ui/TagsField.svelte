<script lang="ts" module>
	/** Names typed with commas between them, as the field sends them: "Food, Fun". */
	export const splitTags = (raw: string): string[] => {
		const out: string[] = [];
		for (const part of raw.split(',')) {
			const name = part.trim().replace(/\s+/g, ' ');
			if (name && !out.some((n) => n.toLowerCase() === name.toLowerCase())) out.push(name);
		}
		return out;
	};
</script>

<script lang="ts">
	/**
	 * The tags on a bill or an expense (ADR-0031), as many as the person likes. The field sends one
	 * value, `tags`: the names with commas between them. With no script it is that plain text box,
	 * which a phone fills like any other. With script each name becomes a pill with an × to take it
	 * off: a comma or Enter turns what is typed into a pill, and Backspace on an empty box takes the
	 * last one off. A name that is not a tag yet becomes one when the form is saved; none at all saves
	 * as General.
	 */
	let {
		value = '',
		suggestions = [],
		id,
		hint,
		problem
	}: {
		value?: string;
		/** The person's tags, offered as they type. */
		suggestions?: string[];
		id: string;
		hint?: string;
		problem?: string;
	} = $props();

	let enhanced = $state(false);
	// Starts from `value`, and starts again when a refused form sends `value` back.
	let names = $derived(splitTags(value));
	let draft = $state('');
	let box = $state<HTMLInputElement>();

	const sent = $derived([...names, draft].join(', '));
	const offered = $derived(
		suggestions.filter((s) => !names.some((n) => n.toLowerCase() === s.toLowerCase()))
	);
	const described = $derived(
		[hint ? `${id}-hint` : '', problem ? `${id}-problem` : ''].filter(Boolean).join(' ') ||
			undefined
	);

	$effect(() => {
		enhanced = true;
		// Saving or resetting the form ends what was being typed; the pills stay, which is where an
		// expense's tags start next time.
		const form = box?.form;
		if (!form) return;
		const keep = () => commit(draft);
		const clear = () => (draft = '');
		form.addEventListener('submit', keep, true);
		form.addEventListener('reset', clear);
		return () => {
			form.removeEventListener('submit', keep, true);
			form.removeEventListener('reset', clear);
		};
	});

	function commit(text: string) {
		names = splitTags([...names, ...text.split(',')].join(','));
		draft = '';
	}

	function oninput(event: Event) {
		// A suggestion picked from the list arrives whole: it becomes a pill at once.
		const picked =
			!(event instanceof InputEvent) || event.inputType === 'insertReplacementText'
				? suggestions.some((s) => s.toLowerCase() === draft.trim().toLowerCase())
				: false;
		if (picked) commit(draft);
		else if (draft.includes(',')) {
			const parts = draft.split(',');
			const rest = parts.pop() ?? '';
			commit(parts.join(','));
			draft = rest.trimStart();
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && draft.trim()) {
			event.preventDefault();
			commit(draft);
		} else if (event.key === 'Backspace' && draft === '' && names.length > 0) {
			names = names.slice(0, -1);
		}
	}
</script>

<div class="field">
	<label for={id}>Tags</label>
	{#if enhanced}
		<!-- The pills and the box read as one field; tapping anywhere in it types. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="pills" class:invalid={problem} onclick={() => box?.focus()}>
			{#each names as name (name)}
				<span class="pill" data-testid="tag-pill"
					>{name}<button
						type="button"
						aria-label={`Take off ${name}`}
						onclick={() => (names = names.filter((n) => n !== name))}>×</button
					></span
				>
			{/each}
			<input
				{id}
				bind:this={box}
				bind:value={draft}
				{oninput}
				{onkeydown}
				onblur={() => commit(draft)}
				list="{id}-list"
				autocomplete="off"
				placeholder={names.length === 0 ? 'General' : ''}
				aria-describedby={described}
				aria-invalid={problem ? 'true' : undefined}
			/>
		</div>
		<input type="hidden" name="tags" value={sent} />
	{:else}
		<input
			{id}
			bind:this={box}
			name="tags"
			{value}
			list="{id}-list"
			autocomplete="off"
			placeholder="General"
			aria-describedby={described}
			aria-invalid={problem ? 'true' : undefined}
		/>
	{/if}
	<datalist id="{id}-list">
		{#each offered as name (name)}<option value={name}></option>{/each}
	</datalist>
	{#if hint}<small class="hint" id="{id}-hint">{hint}</small>{/if}
	{#if problem}<p class="problem" id="{id}-problem">{problem}</p>{/if}
</div>

<style>
	/* Dressed as the other fields (controls.css `.field input`), with the pills inside the box. */
	.pills {
		box-sizing: border-box;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
		min-height: var(--control-height);
		padding: var(--space-1) var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-2);
		background: var(--color-surface-2);
		cursor: text;
	}
	.pills:focus-within {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}
	.pills.invalid {
		border-color: var(--color-warn);
	}
	.pills input {
		flex: 1 1 6rem;
		width: auto;
		min-width: 6rem;
		min-height: 2rem;
		padding: 0 var(--space-1);
		border: 0;
		outline: 0;
		background: transparent;
	}
	.pill {
		display: inline-flex;
		align-items: center;
		padding-left: var(--space-3);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--color-accent) 18%, transparent);
		color: var(--color-text);
		font-size: var(--text-sm);
	}
	/* The × is small to see, but 32px to tap. */
	.pill button {
		display: inline-grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		padding: 0;
		border: 0;
		border-radius: var(--radius-pill);
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: var(--text-base);
		cursor: pointer;
	}
	.pill button:hover,
	.pill button:focus-visible {
		background: color-mix(in srgb, var(--color-accent) 30%, transparent);
	}
	.pill button:focus-visible {
		outline: 2px solid var(--color-accent);
	}
</style>
