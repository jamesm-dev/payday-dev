/**
 * Where a page's back arrow goes: the page the person came from, by name (PageHeader).
 *
 * Arriving by a link, a form or a `goto`, the page before this one in the browser's history is the
 * page it came from: that is written into this history entry, so a reload or a return by the
 * browser's Back and Forward finds it again, and the arrow can use the browser's own Back
 * (`history: true`). A copy is kept for the tab by the page's address, for an entry that lost it (a
 * form posted without a script opens a new one; closing a box replaces it): the arrow then follows
 * a link to that page instead, since it is no longer the one before in the history. With neither,
 * `null`: the page's own `back` (the page above it) is used.
 *
 * Names come from the pages themselves: every page with a PageHeader writes its title for the tab as
 * it is shown. The home screen has none, so it is named here.
 */
export type CameFrom = { href: string; label: string; history: boolean };

type Navigation = {
	from: { url: URL } | null;
	type: string;
};

export type Env = {
	history: { state: unknown; replaceState(data: unknown, unused: string): void };
	storage: {
		getItem(key: string): string | null;
		setItem(key: string, value: string): void;
	} | null;
	location: { pathname: string; origin: string };
};

const ENTRY = 'payday:back';
const BY_PAGE = 'payday:back-by-page';
const TITLES = 'payday:titles';
/** Pages without a PageHeader, by the name the app gives them. */
const NAMES: Record<string, string> = { '/': 'Home' };

function read<T>(env: Env, key: string): Record<string, T> {
	try {
		return JSON.parse(env.storage?.getItem(key) ?? '{}') ?? {};
	} catch {
		return {};
	}
}

function write(env: Env, key: string, value: unknown) {
	try {
		env.storage?.setItem(key, JSON.stringify(value));
	} catch {
		// Storage full or refused (a private window): the arrow falls back to the page above.
	}
}

function browser(): Env {
	let storage: Env['storage'] = null;
	try {
		storage = sessionStorage;
	} catch {
		// Refused: nothing kept for the tab.
	}
	return { history, storage, location };
}

export function cameFrom(
	navigation: Navigation,
	title: string,
	env: Env = browser()
): CameFrom | null {
	const here = env.location.pathname;
	const titles = read<string>(env, TITLES);
	titles[here] = title;
	write(env, TITLES, titles);

	const { from, type } = navigation;
	let found: CameFrom | null = null;
	const pushed = type === 'link' || type === 'goto' || type === 'form';
	if (pushed && from && from.url.origin === env.location.origin && from.url.pathname !== here) {
		const path = from.url.pathname;
		found = {
			href: path + from.url.search,
			label: titles[path] ?? NAMES[path] ?? '',
			history: true
		};
		const state =
			env.history.state && typeof env.history.state === 'object' ? env.history.state : {};
		env.history.replaceState({ ...state, [ENTRY]: found }, '');
	} else {
		const state = env.history.state as Record<string, unknown> | null;
		const kept = state?.[ENTRY] as CameFrom | undefined;
		if (kept?.href) found = kept;
		else {
			const last = read<CameFrom>(env, BY_PAGE)[here];
			if (last?.href) found = { ...last, history: false };
		}
	}
	if (found) {
		const byPage = read<CameFrom>(env, BY_PAGE);
		byPage[here] = { ...found, history: false };
		write(env, BY_PAGE, byPage);
	}
	return found;
}
