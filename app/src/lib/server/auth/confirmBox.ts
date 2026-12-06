import { eq } from 'drizzle-orm';
import type { Db } from '#lib/server/db/open.ts';
import { owner } from '#lib/server/db/schema.ts';
import { googleConfig } from './google/config.ts';
import { safeNext } from './next.ts';
import { hasPassword, PasswordBusyError } from './password.ts';
import { listPasskeys } from './passkeys.ts';
import { PASSWORD_CHANGED, TOO_MANY } from './signInAttempt.ts';

/**
 * The "Confirm it is you" box (`#lib/auth/ConfirmItIsYou.svelte`) can be dropped into any page. A page
 * gives it `confirmBoxData(...)` from its load, and the box posts to Settings > Security's `confirm`
 * action with the page to come back to.
 */

/**
 * What a refused confirmation says, by a short code. Without a script the refusal comes back to the
 * page as `?confirm=<code>`: a code, never text, so nothing a link carries can put words on the page.
 */
export const CONFIRM_PROBLEMS = {
	wrong: 'That password is not right.',
	many: TOO_MANY,
	busy: new PasswordBusyError().message,
	changed: PASSWORD_CHANGED
} as const;

export type ConfirmProblemCode = keyof typeof CONFIRM_PROBLEMS;

const BASE = 'http://payday.invalid';

/**
 * The page to come back to after confirming, or null when none was asked for. Only a same-site path
 * is ever returned (`safeNext`: anything that could leave the site becomes "/"), and the `confirm`
 * parameter that opens the box is taken off, so coming back never reopens it.
 */
export function confirmReturn(raw: unknown): string | null {
	if (typeof raw !== 'string' || raw === '') return null;
	const url = new URL(safeNext(raw), BASE);
	url.searchParams.delete('confirm');
	return url.pathname + url.search;
}

/** Where a refused confirmation goes without a script: back to the page, box open, with the reason. */
export function confirmRefusedAt(returnTo: string, code: ConfirmProblemCode): string {
	const url = new URL(returnTo, BASE);
	url.searchParams.set('confirm', code);
	return url.pathname + url.search;
}

/** What the box needs from a page's load: which ways to confirm exist, and what was refused. */
export type ConfirmBoxData = {
	password: boolean;
	passkeys: boolean;
	google: boolean;
	/** The reason a confirmation made without a script was refused, from `?confirm=<code>`. */
	problem: string | null;
};

export async function confirmBoxData(db: Db, ownerId: number, url: URL): Promise<ConfirmBoxData> {
	const code = url.searchParams.get('confirm') ?? '';
	let google = false;
	if (googleConfig() !== null) {
		const [row] = await db
			.select({ sub: owner.googleSub })
			.from(owner)
			.where(eq(owner.id, ownerId));
		google = !!row?.sub;
	}
	return {
		password: await hasPassword(db, ownerId),
		passkeys: (await listPasskeys(db, ownerId)).length > 0,
		google,
		problem: Object.hasOwn(CONFIRM_PROBLEMS, code)
			? CONFIRM_PROBLEMS[code as ConfirmProblemCode]
			: null
	};
}
