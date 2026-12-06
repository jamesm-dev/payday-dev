import { eq } from 'drizzle-orm';
import type { Db } from '#lib/server/db/open.ts';
import { owner } from '#lib/server/db/schema.ts';
import { MAX_EMAIL_LENGTH, normaliseEmail } from './email.ts';
import { sha256Hex } from './tokens.ts';

/*
 * Who the sign-in form is asking for. The form takes an email and a password, and the email is
 * required (the owner's request, 2026-11-16): a blank one is refused before anything is looked up.
 * The first owner, who registered before emails existed, adds theirs in Settings › Security; until
 * they do, their passkey or a recovery code signs them in.
 *
 * Nothing here says whether an email has an account: an email nobody owns and one that is not an
 * address at all both come back as no owner, and the caller checks the password against a dummy
 * hash, the same work as for a real person. The one place that DOES say is the email step of
 * /signin, which looks the email up once, under its own limit (emailCheck.ts, ADR-0030); the
 * password step must never become a second way to check.
 */

export type SignInIdentity = {
	/** Normalised, or null when the field was blank or was not a usable address. */
	email: string | null;
	blank: boolean;
	/** What the limits count wrong passwords against (see accountKeyOf). */
	key: string;
};

/**
 * What wrong passwords for one account are counted under. A blank email, and an owner who has no
 * email, share one key. Anything else is the hash of the (lower case) address: the same for a real
 * account and an invented one, so counting says nothing about which exist, and the address itself
 * is never stored in the counters.
 */
export const accountKeyOf = (email: string | null): string =>
	email === null || email.trim() === '' ? 'blank' : sha256Hex(email.trim().toLowerCase());

/** Reads the form's email field. Pure: no database, nothing logged. */
export function signInIdentity(raw: unknown): SignInIdentity {
	const text = typeof raw === 'string' ? raw.trim() : '';
	if (text === '') return { email: null, blank: true, key: 'blank' };
	const checked = normaliseEmail(text);
	if (checked.ok) return { email: checked.email, blank: false, key: accountKeyOf(checked.email) };
	// Not an address: it can never match an account, but it is still counted, under its own key.
	return { email: null, blank: false, key: accountKeyOf(text.slice(0, MAX_EMAIL_LENGTH)) };
}

/** The owner to check the password against, or null (check a dummy hash instead). */
export async function findSignInOwner(db: Db, identity: SignInIdentity): Promise<number | null> {
	if (identity.email === null) return null;
	const [row] = await db
		.select({ id: owner.id })
		.from(owner)
		.where(eq(owner.email, identity.email))
		.limit(1);
	return row?.id ?? null;
}
