import { fail, redirect } from '@sveltejs/kit';
import { dev } from '$app/env';
import { OWNER_SETUP_CODE } from '$app/env/private';
import { registerWithPassword } from '#lib/server/auth/account.ts';
import { clientKey, startPasswordSession, startSession } from '#lib/server/auth/cookie.ts';
import { normaliseEmail } from '#lib/server/auth/email.ts';
import {
	emailChecks,
	EMAIL_CHECKS_REFUSED,
	FULL_EMAIL_MESSAGE
} from '#lib/server/auth/emailCheck.ts';
import { googleFor } from '#lib/server/auth/google/complete.ts';
import { failureBrake, waitForBrakes } from '#lib/server/auth/failureBrake.ts';
import { refuseFirstRegistration } from '#lib/server/auth/firstRegistration.ts';
import { safeNext } from '#lib/server/auth/next.ts';
import { PasswordBusyError, verifyOwnerPassword } from '#lib/server/auth/password.ts';
import { anyPasskeyExists, CLOSED_REGISTRATION, ownerExists } from '#lib/server/auth/passkeys.ts';
import { findSignInOwner, signInIdentity } from '#lib/server/auth/signInLookup.ts';
import {
	beginRecoveryAttempt,
	beginSignInAttempt,
	PASSWORD_CHANGED,
	TOO_MANY
} from '#lib/server/auth/signInAttempt.ts';
import { redeemRecoveryCode } from '#lib/server/auth/recovery.ts';
import { forgetEmail, rememberedEmail } from '#lib/server/auth/rememberedEmail.ts';
import { signUp, signUpFull } from '#lib/server/auth/signUp.ts';
import { getOwnerEmail } from '#lib/server/auth/ownerEmail.ts';
import { getDb } from '#lib/server/db/index.ts';
import type { Db } from '#lib/server/db/open.ts';
import type { Actions, PageServerLoad } from './$types';

/** One message for every refusal of an email and password: it never says which of the two was wrong. */
const SIGNIN_WRONG = 'That email or password is not right. Check both, then try again.';
/** Every account has an email (the owner's request, 2026-11-16), so the field is required. */
const EMAIL_NEEDED = 'Enter your email.';

export const load: PageServerLoad = async ({ locals, url, request, setHeaders, cookies }) => {
	const next = safeNext(url.searchParams.get('next'));
	if (locals.ownerId !== null) redirect(303, next);
	// Never kept by the browser, so Back after signing in asks the server again, which sends a
	// signed-in owner on (above) instead of showing a stale sign-in page from the back-forward
	// cache. Only on a plain visit: after a form post the action may already have set this header
	// (registration does), and SvelteKit refuses to set one twice.
	if (request.method === 'GET') setHeaders({ 'cache-control': 'no-store' });
	const db = await getDb();
	const open = !(await ownerExists(db));
	// "Create your password" shows only while nobody has registered; then it is sign-in.
	// In production the first owner also needs the setup code (OWNER_SETUP_CODE); development does not.
	// The device button shows only once the owner has added one.
	return {
		registrationOpen: open,
		// The email this device signed in with last, so the page can open at the password step. Read from
		// the cookie alone: nothing is looked up, so it is no way around the email-check limit (ADR-0030).
		// With nobody registered there is nothing to sign in to, so it is not offered.
		remembered: open ? null : rememberedEmail(cookies, url),
		needsSetupCode: !dev,
		hasPasskey: !open && (await anyPasskeyExists(db)),
		// "Continue with Google": null (so nothing shows, not even a word) while Google is switched
		// off, and while nobody has an account yet (ADR-0028).
		google: !open && googleFor(url) ? { path: '/signin/google' } : null,
		next
	};
};

/**
 * Gives back the email check that led to this sign-in or new account, but only the check of THIS
 * account's own email, read from the database, never what the form said (emailCheck.ts).
 */
const giveBackFor = async (db: Db, address: string, ownerId: number) =>
	emailChecks.giveBack(db, address, await getOwnerEmail(db, ownerId).catch(() => null));

/** The email as typed, for the box to keep (the sender's own text, never looked at). */
const typedEmailOf = (value: FormDataEntryValue | null) =>
	typeof value === 'string' ? value.slice(0, 254) : '';

export const actions: Actions = {
	/**
	 * The email step (ADR-0030): says whether the email has an account, under its limit, and so which
	 * step comes next. The one place that does; the password step never does. Works without JavaScript.
	 */
	email: async (event) => {
		const form = await event.request.formData();
		const next = safeNext(String(form.get('next') ?? ''));
		const typed = typedEmailOf(form.get('email'));
		const refused = (status: number, message: string) =>
			fail(status, {
				which: 'email' as const,
				field: 'email' as const,
				next,
				email: typed,
				message
			});

		// Refused before anything is looked up or counted: it says nothing about any account.
		const checked = normaliseEmail(form.get('email'));
		if (!checked.ok) return refused(400, typed.trim() === '' ? EMAIL_NEEDED : checked.message);

		const db = await getDb();
		const charged = await emailChecks.charge(db, clientKey(event), checked.email);
		if (!charged.ok) return refused(429, EMAIL_CHECKS_REFUSED);

		event.setHeaders({ 'cache-control': 'no-store' });
		const answer = (step: 'password' | 'new') => ({
			which: 'email' as const,
			step,
			email: checked.email,
			next
		});
		// Nobody has registered yet: this is the first account, which also needs the setup code.
		if (!(await ownerExists(db))) return answer('new');
		if ((await findSignInOwner(db, signInIdentity(checked.email))) !== null) {
			return answer('password');
		}
		// No account for this email. Say so now if there is no room, rather than after a password is typed.
		if (await signUpFull(db)) return refused(403, FULL_EMAIL_MESSAGE);
		return answer('new');
	},

	/** A new account from the new-password step: the same sign-up as ever (signUp.ts). */
	signup: async (event) => {
		if (event.locals.ownerId !== null) redirect(303, '/');
		const form = await event.request.formData();
		const next = safeNext(String(form.get('next') ?? ''));
		const email = typedEmailOf(form.get('email'));
		const db = await getDb();
		const key = clientKey(event);
		const result = await signUp(db, {
			email: form.get('email'),
			password: form.get('password'),
			again: form.get('again'),
			address: key
		});
		if (!result.ok) {
			return fail(result.status, {
				which: 'signup' as const,
				reason: result.reason,
				field: result.field === 'form' ? ('none' as const) : result.field,
				next,
				// What was typed comes back, so a mistake does not mean typing it again. Never the password.
				email,
				message: result.message
			});
		}
		await startSession(db, event, result.ownerId, 'registration');
		await giveBackFor(db, key, result.ownerId);
		// The only time the codes exist in plain text; only their hashes are stored.
		event.setHeaders({ 'cache-control': 'no-store' });
		return { which: 'signup' as const, recoveryCodes: result.recoveryCodes };
	},

	/**
	 * The pencil in the locked email: this device forgets the email it remembered, and the page goes back
	 * to the email step with the same email in the box, to fix or replace. The email comes back in the
	 * answer, never in the address. A plain form post, so it works without JavaScript.
	 */
	forget: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const next = safeNext(String(form.get('next') ?? ''));
		forgetEmail(cookies, url);
		return { which: 'forget' as const, email: typedEmailOf(form.get('email')), next };
	},

	/** The first registration. Works without JavaScript: a plain form post. */
	register: async (event) => {
		const form = await event.request.formData();
		const key = clientKey(event);
		const next = safeNext(String(form.get('next') ?? ''));
		// What was typed comes back with every refusal, so the field keeps it (with or without
		// JavaScript). It is the sender's own text.
		const email = typedEmailOf(form.get('email'));
		// Closed first, before the setup code is looked at: while anyone has an account the answer is
		// the same whatever code was sent, so a post cannot tell a right code from a wrong one.
		if (await ownerExists(await getDb())) {
			return fail(403, {
				which: 'register' as const,
				field: 'password' as const,
				next,
				email,
				message: CLOSED_REGISTRATION
			});
		}
		const refusal = await refuseFirstRegistration(await getDb(), form.get('setupCode'), key);
		if (refusal)
			return fail(refusal.status, {
				which: 'register' as const,
				field: 'setupCode' as const,
				next,
				email,
				message: refusal.message
			});

		const result = await registerWithPassword(
			await getDb(),
			form.get('email'),
			form.get('password'),
			form.get('again'),
			OWNER_SETUP_CODE
		);
		if (!result.ok) {
			return fail(result.refusal.status, {
				which: 'register' as const,
				field: result.refusal.field ?? ('password' as const),
				next,
				email,
				message: result.refusal.message
			});
		}
		await startSession(await getDb(), event, result.ownerId, 'registration');
		await giveBackFor(await getDb(), key, result.ownerId);
		// The only time the codes exist in plain text; only their hashes are stored.
		event.setHeaders({ 'cache-control': 'no-store' });
		return { which: 'register' as const, recoveryCodes: result.recoveryCodes };
	},

	/** Works without JavaScript: a plain form post. */
	password: async (event) => {
		const form = await event.request.formData();
		const next = safeNext(String(form.get('next') ?? ''));
		const key = clientKey(event);
		// Who is asking for, read without the database. Never logged: an email is a person.
		const identity = signInIdentity(form.get('email'));
		// A blank email is refused before anything is looked up or counted: it says nothing about
		// any account, and costs no hash.
		if (identity.blank) {
			return fail(400, {
				which: 'password' as const,
				field: 'email' as const,
				next,
				email: '',
				message: EMAIL_NEEDED
			});
		}
		// Given a queue place now, before the brake or the hash. Wrong passwords are counted per address
		// (refused only at a high number) and per account (which only slows); see beginSignInAttempt.
		const attempt = await beginSignInAttempt(await getDb(), key, identity.key);
		const refused = (status: number, message: string) =>
			fail(status, {
				which: 'password' as const,
				field: 'password' as const,
				next,
				// What was typed comes back for the page without JavaScript; it is the sender's own text.
				email: typeof form.get('email') === 'string' ? String(form.get('email')).slice(0, 254) : '',
				message
			});
		if (!attempt.ok)
			return refused(
				attempt.reason === 'busy' ? 503 : 429,
				attempt.reason === 'busy' ? new PasswordBusyError().message : TOO_MANY
			);

		let success = false;
		let signedInAs: number | undefined;
		try {
			// Spread-out guessing is slowed here, for everyone alike, and guessing at one account more (see
			// failureBrake.ts). A delay only: it never refuses.
			const db = await getDb();
			await waitForBrakes(db, identity.key, { site: failureBrake });
			let check;
			// An email nobody has, a blank one once everyone has an email, and a real person all do the
			// same work: an unknown owner is checked against a dummy hash (ids start at 1, so 0 never
			// matches a row), so neither the answer nor the time says whether an email has an account.
			const ownerId = (await findSignInOwner(db, identity)) ?? 0;
			try {
				check = await verifyOwnerPassword(db, ownerId, form.get('password'));
			} catch (error) {
				if (error instanceof PasswordBusyError) return refused(503, error.message);
				throw error;
			}
			if (!check.ok) {
				await failureBrake.recordFailure(db);
				return refused(400, SIGNIN_WRONG);
			}

			// The password may have been changed while this one waited: then it is the OLD one.
			if (!(await startPasswordSession(db, event, ownerId, check.hash as string))) {
				await failureBrake.recordFailure(db);
				return refused(400, PASSWORD_CHANGED);
			}
			signedInAs = ownerId;
			success = true;
		} finally {
			await attempt.done(success);
		}
		// The email check that led here gives its place back (ADR-0030).
		await giveBackFor(await getDb(), key, signedInAs ?? 0);
		redirect(303, next);
	},

	/** Works without JavaScript: a plain form post. */
	recovery: async (event) => {
		const form = await event.request.formData();
		const next = safeNext(String(form.get('next') ?? ''));
		const code = String(form.get('code') ?? '');
		// The email the page was showing, handed back so a refusal stays at the password step.
		const email = typedEmailOf(form.get('email'));

		const db = await getDb();
		const attempt = await beginRecoveryAttempt(db, clientKey(event));
		if (!attempt.ok)
			return fail(429, {
				which: 'recovery' as const,
				field: 'code' as const,
				next,
				email,
				message: TOO_MANY
			});

		let ownerId: number | null = null;
		try {
			await failureBrake.wait(db);
			ownerId = await redeemRecoveryCode(db, code);
			if (ownerId !== null) await startSession(db, event, ownerId, 'recovery');
		} finally {
			await attempt.done(ownerId !== null);
		}
		if (ownerId === null) {
			await failureBrake.recordFailure(db);
			return fail(400, {
				which: 'recovery' as const,
				field: 'code' as const,
				next,
				email,
				message: 'That recovery code did not work. Each one can be used once.'
			});
		}
		await giveBackFor(db, clientKey(event), ownerId);

		// A recovery code means the password is forgotten (or the devices are lost): go straight to
		// setting a new one. The page does the rest; it is allowed without the old password for 10 minutes.
		redirect(303, `/settings/security/password?next=${encodeURIComponent(next)}`);
	}
};
