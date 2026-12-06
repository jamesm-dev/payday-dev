import type { Db } from '#lib/server/db/open.ts';
import { log } from '#lib/server/log.ts';
import * as counter from './attemptCounter.ts';
import { createRateLimiter, limiterKey, type RateLimiter } from './rateLimit.ts';
import { sha256Hex } from './tokens.ts';

/*
 * The email step's limit (ADR-0030). The email step is the one place that says whether an email has an
 * account, so how many emails one address may check is limited. Kept in the database (rateLimit.ts), per
 * address, IPv6 by /48, like the sign-in limits:
 *
 *  - after SLOW_AFTER checks in 10 minutes, each further check waits WAIT_MS before it is answered;
 *  - past REFUSE_AFTER checks in an hour, a check is refused until the hour passes.
 *
 * A check that ends in a sign-in or a new account gives its place back (`giveBack`), so people who share
 * one mobile network's address do not use up each other's checks. But only the place of THAT email: each
 * check leaves a one-time marker (address + a hash of the email, 10 minutes), and a give-back must take
 * the marker of the account that just signed in. Otherwise someone could check a stranger's email, sign
 * in to their own account, and get every check back. Nothing here holds state of its own,
 * and the email is never an input: only the address is counted.
 */

export const EMAIL_CHECKS_SLOW_AFTER = 10;
export const EMAIL_CHECKS_SLOW_WINDOW_MS = 10 * 60 * 1000;
export const EMAIL_CHECKS_REFUSE_AFTER = 30;
export const EMAIL_CHECKS_REFUSE_WINDOW_MS = 60 * 60 * 1000;
export const EMAIL_CHECK_WAIT_MS = 3000;

export const EMAIL_CHECKS_REFUSED =
	'You have tried many emails. Please wait a while, then try again.';
/** Said at the email step when the email has no account and there is no room for a new one. */
export const FULL_EMAIL_MESSAGE =
	'This email has no account, and sign-up is full for now. Check the email, or try again later.';

export type EmailCheck = { ok: true; waitedMs: number } | { ok: false };

export const EMAIL_CHECK_MARKER_SCOPE = 'email-check-marker';
const MARKER_MS = 10 * 60 * 1000;

export type EmailChecks = {
	/** Counts one check of `email` (normalised) for the address, waiting first when it is past the slow-down. */
	charge(db: Db, address: string, email: string, now?: number): Promise<EmailCheck>;
	/**
	 * Gives back one check of the address, only if that address checked THIS email in the last 10 minutes
	 * and has not given it back yet. `email` is the signed-in account's own email, never the form's.
	 */
	giveBack(db: Db, address: string, email: string | null, now?: number): Promise<void>;
};

/** Whose check it was: the address and a hash of the email, so no email is ever stored. */
const markerKey = (address: string, email: string) =>
	`${limiterKey(address, 48)}|${sha256Hex(email.trim().toLowerCase())}`;

export function createEmailChecks({
	slowAfter = EMAIL_CHECKS_SLOW_AFTER,
	refuseAfter = EMAIL_CHECKS_REFUSE_AFTER,
	waitMs = EMAIL_CHECK_WAIT_MS,
	sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
}: {
	slowAfter?: number;
	refuseAfter?: number;
	waitMs?: number;
	sleep?: (ms: number) => Promise<void>;
} = {}): EmailChecks {
	const recent: RateLimiter = createRateLimiter(
		'email-check-recent',
		slowAfter,
		EMAIL_CHECKS_SLOW_WINDOW_MS,
		5000,
		48
	);
	const hourly: RateLimiter = createRateLimiter(
		'email-check-hour',
		refuseAfter,
		EMAIL_CHECKS_REFUSE_WINDOW_MS,
		5000,
		48
	);
	return {
		async charge(db, address, email, now = Date.now()) {
			// Refused first, and a refused check counts for nothing more.
			if (!(await hourly.hit(db, address, now))) return { ok: false };
			const slow = await recent.isLimited(db, address, now);
			await recent.recordFailure(db, address, now);
			await counter.count(db, EMAIL_CHECK_MARKER_SCOPE, markerKey(address, email), {
				now,
				ttlMs: MARKER_MS,
				keep: 30,
				maxKeys: 5000
			});
			if (slow) await sleep(waitMs);
			return { ok: true, waitedMs: slow ? waitMs : 0 };
		},
		async giveBack(db, address, email, now = Date.now()) {
			if (!email) return;
			// Best effort: the sign-in that earned this has already happened and must not fail on it.
			try {
				const marker = markerKey(address, email);
				if (!(await counter.takeNewest(db, EMAIL_CHECK_MARKER_SCOPE, marker, now))) return;
				await Promise.all([hourly.refund(db, address), recent.refund(db, address)]);
			} catch (error) {
				log({ level: 'warn', msg: 'email check not given back', reason: String(error) });
			}
		}
	};
}

export const emailChecks = createEmailChecks();
