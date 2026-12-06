import { describe, expect, it } from 'vitest';
import { cameFrom, type Env } from './cameFrom.ts';

/** One tab: its storage, and a history whose entries keep their own state. */
function tab() {
	const store = new Map<string, string>();
	const entries: unknown[] = [null];
	let at = 0;
	const env: Env & { go(path: string): void; back(): void } = {
		storage: {
			getItem: (key) => store.get(key) ?? null,
			setItem: (key, value) => void store.set(key, value)
		},
		history: {
			get state() {
				return entries[at];
			},
			replaceState(data) {
				entries[at] = data;
			}
		},
		location: { pathname: '/', origin: 'https://payday.test' },
		go(path) {
			entries.splice(at + 1, entries.length, { router: at + 1 });
			at += 1;
			env.location.pathname = path;
		},
		back() {
			at -= 1;
		}
	};
	return env;
}

const from = (path: string) => ({ url: new URL(path, 'https://payday.test') });

describe('the back arrow goes to the page the person came from, and names it', () => {
	it('a link from Home: the browser’s Back, to Home', () => {
		const env = tab();
		env.go('/settings');
		expect(cameFrom({ from: from('/'), type: 'link' }, 'Settings', env)).toEqual({
			href: '/',
			label: 'Home',
			history: true
		});
		// The router's own state in the entry is kept.
		expect(env.history.state).toMatchObject({ router: 1 });
	});

	it('names a page by the title it showed, and keeps its address with the query', () => {
		const env = tab();
		env.go('/plan');
		cameFrom({ from: from('/'), type: 'link' }, 'Your next six paychecks', env);
		env.go('/schedule/2');
		expect(cameFrom({ from: from('/plan?week=2'), type: 'link' }, 'Rent', env)).toEqual({
			href: '/plan?week=2',
			label: 'Your next six paychecks',
			history: true
		});
	});

	it('back on a page by the browser’s Back, or a reload: the same page as before, from its entry', () => {
		const env = tab();
		env.go('/plan');
		cameFrom({ from: from('/'), type: 'link' }, 'Your next six paychecks', env);
		env.go('/schedule/2');
		cameFrom({ from: from('/plan'), type: 'link' }, 'Rent', env);
		env.go('/settings');
		cameFrom({ from: from('/schedule/2'), type: 'link' }, 'Settings', env);
		env.back();
		env.location.pathname = '/schedule/2';
		expect(cameFrom({ from: from('/settings'), type: 'popstate' }, 'Rent', env)).toEqual({
			href: '/plan',
			label: 'Your next six paychecks',
			history: true
		});
		expect(cameFrom({ from: null, type: 'enter' }, 'Rent', env)?.history).toBe(true);
	});

	it('an entry that lost it (a form posted without a script): a link to the same page, not Back', () => {
		const env = tab();
		env.go('/schedule/2');
		cameFrom({ from: from('/'), type: 'link' }, 'Rent', env);
		env.go('/schedule/2');
		expect(cameFrom({ from: null, type: 'enter' }, 'Rent', env)).toEqual({
			href: '/',
			label: 'Home',
			history: false
		});
	});

	it('opened in a new tab, or a page it has no name for: nothing, or no name', () => {
		const env = tab();
		env.go('/settings');
		expect(cameFrom({ from: null, type: 'enter' }, 'Settings', env)).toBeNull();
		env.go('/settings/security');
		expect(cameFrom({ from: from('/checkin/done'), type: 'link' }, 'Security', env)?.label).toBe(
			''
		);
	});

	it('the same page with another query is not where it came from', () => {
		const env = tab();
		env.go('/loans/new');
		cameFrom({ from: from('/loans'), type: 'link' }, 'Kinds of loan', env);
		env.go('/loans/new');
		expect(cameFrom({ from: from('/loans/new'), type: 'form' }, 'Kinds of loan', env)).toEqual({
			href: '/loans',
			label: '',
			history: false
		});
	});
});
