import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '#lib/server/db/open.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { attemptCounter } from '#lib/server/db/schema.ts';
import {
	createEmailChecks,
	EMAIL_CHECK_WAIT_MS,
	EMAIL_CHECKS_REFUSE_WINDOW_MS,
	EMAIL_CHECKS_SLOW_WINDOW_MS
} from './emailCheck.ts';

let db: Db;
const sleep = vi.fn(async () => {});
const checks = () => createEmailChecks({ sleep });
const T0 = 1_000_000;

beforeEach(async () => {
	db = await freshDb();
	sleep.mockClear();
});

/** Makes `n` checks from one address, a second apart, and returns the last answer. */
async function check(n: number, address = '203.0.113.9', from = T0) {
	const limits = checks();
	let last;
	for (let i = 0; i < n; i++)
		last = await limits.charge(db, address, `p${i}@example.com`, from + i * 1000);
	return last!;
}

describe('TSK-e90cc7 the email-check limit', () => {
	it('answers the first 10 checks at once, then makes each further one wait 3 seconds', async () => {
		await check(10);
		expect(sleep).not.toHaveBeenCalled();
		const eleventh = await checks().charge(db, '203.0.113.9', 'x@example.com', T0 + 20_000);
		expect(eleventh).toEqual({ ok: true, waitedMs: EMAIL_CHECK_WAIT_MS });
		expect(sleep).toHaveBeenCalledWith(3000);
		expect(await checks().charge(db, '203.0.113.9', 'x@example.com', T0 + 21_000)).toMatchObject({
			ok: true
		});
		expect(sleep).toHaveBeenCalledTimes(2);
	});

	it('stops waiting once the 10 minutes have passed, though the hour still counts', async () => {
		await check(12);
		sleep.mockClear();
		const later = await checks().charge(
			db,
			'203.0.113.9',
			'x@example.com',
			T0 + EMAIL_CHECKS_SLOW_WINDOW_MS + 60_000
		);
		expect(later).toEqual({ ok: true, waitedMs: 0 });
		expect(sleep).not.toHaveBeenCalled();
	});

	it('refuses the 31st check in an hour, and answers again when the hour has passed', async () => {
		expect(await check(30)).toMatchObject({ ok: true });
		expect(await checks().charge(db, '203.0.113.9', 'x@example.com', T0 + 40_000)).toEqual({
			ok: false
		});
		// A refused check costs nothing more.
		expect(await checks().charge(db, '203.0.113.9', 'x@example.com', T0 + 41_000)).toEqual({
			ok: false
		});
		const after = await checks().charge(
			db,
			'203.0.113.9',
			'x@example.com',
			T0 + EMAIL_CHECKS_REFUSE_WINDOW_MS + 31_000
		);
		expect(after).toMatchObject({ ok: true });
	});

	it('counts each address by itself, and an IPv6 address by its /48', async () => {
		await check(30, '203.0.113.9');
		expect(await checks().charge(db, '203.0.113.10', 'x@example.com', T0 + 50_000)).toMatchObject({
			ok: true
		});
		await check(30, '2001:db8:1:2::1', T0 + 100_000);
		// Same /48 (2001:db8:1), a different /64 and host: the same client.
		expect(
			await checks().charge(db, '2001:db8:1:9:aaaa::7', 'x@example.com', T0 + 140_000)
		).toEqual({ ok: false });
		// Another /48 is another client.
		expect(await checks().charge(db, '2001:db8:2::1', 'x@example.com', T0 + 140_000)).toMatchObject(
			{ ok: true }
		);
	});

	it('gives a check back when it ended in a sign-in to the email that was checked', async () => {
		const limits = checks();
		const ana = 'ana@example.com';
		for (let i = 0; i < 9; i++) await limits.charge(db, '203.0.113.9', `p${i}@example.com`, T0 + i);
		await limits.charge(db, '203.0.113.9', ana, T0 + 20);
		await limits.giveBack(db, '203.0.113.9', ana, T0 + 21);
		// Back to 9: the next check is still answered at once, and the one after waits.
		expect(await limits.charge(db, '203.0.113.9', 'q@example.com', T0 + 22)).toEqual({
			ok: true,
			waitedMs: 0
		});
		expect(await limits.charge(db, '203.0.113.9', 'r@example.com', T0 + 23)).toMatchObject({
			waitedMs: EMAIL_CHECK_WAIT_MS
		});
	});

	it('does not turn away people who share one address, each checking their own email and signing in', async () => {
		const limits = checks();
		for (let person = 0; person < 80; person++) {
			const email = `person${person}@example.com`;
			const at = T0 + person * 1000;
			expect(await limits.charge(db, '198.51.100.7', email, at)).toEqual({ ok: true, waitedMs: 0 });
			await limits.giveBack(db, '198.51.100.7', email, at + 500);
		}
		expect(sleep).not.toHaveBeenCalled();
	});

	it('gives nothing back for a sign-in to a different email: the check-a-stranger, sign-in-as-me loop gets no free checks', async () => {
		const limits = checks();
		const me = 'me@example.com';
		let slowedAt = 0;
		let refusedAt = 0;
		for (let i = 1; i <= 40; i++) {
			const at = T0 + i * 1000;
			// Check someone else's email, then sign in to my own account (which was never checked).
			const answer = await limits.charge(db, '203.0.113.9', `victim${i}@example.com`, at);
			await limits.giveBack(db, '203.0.113.9', me, at + 100);
			if (!answer.ok) {
				refusedAt ||= i;
			} else if (answer.waitedMs > 0) slowedAt ||= i;
		}
		expect(slowedAt).toBe(11);
		expect(refusedAt).toBe(31);
	});

	it('a marker is used only once, however many times the same sign-in gives back', async () => {
		const limits = checks();
		const ana = 'ana@example.com';
		for (let i = 0; i < 10; i++)
			await limits.charge(db, '203.0.113.9', `p${i}@example.com`, T0 + i);
		await limits.charge(db, '203.0.113.9', ana, T0 + 20);
		for (let i = 0; i < 5; i++) await limits.giveBack(db, '203.0.113.9', ana, T0 + 30 + i);
		// 11 checks, one given back, once: 10 still count in the hour, not 6.
		const [hour] = await db
			.select()
			.from(attemptCounter)
			.where(eq(attemptCounter.scope, 'email-check-hour'));
		expect(hour.stamps).toHaveLength(10);
	});

	it('a marker is for one address and one email, ends after 10 minutes, and is spelled the same in any case', async () => {
		const limits = checks();
		await limits.charge(db, '203.0.113.9', 'ana@example.com', T0);
		// Another address, another email, or too late: nothing given back.
		await limits.giveBack(db, '203.0.113.10', 'ana@example.com', T0 + 1);
		await limits.giveBack(db, '203.0.113.9', 'bob@example.com', T0 + 1);
		await limits.giveBack(
			db,
			'203.0.113.9',
			'ana@example.com',
			T0 + EMAIL_CHECKS_SLOW_WINDOW_MS + 1
		);
		await limits.giveBack(db, '203.0.113.9', null, T0 + 1);
		const rows = await db
			.select()
			.from(attemptCounter)
			.where(eq(attemptCounter.scope, 'email-check-hour'));
		expect(rows[0].stamps).toHaveLength(1);
		await limits.giveBack(db, '203.0.113.9', ' ANA@Example.com ', T0 + 2);
		const after = await db
			.select()
			.from(attemptCounter)
			.where(eq(attemptCounter.scope, 'email-check-hour'));
		expect(after[0].stamps).toHaveLength(0);
	});

	it('stores no email: only a hash is in the marker', async () => {
		await checks().charge(db, '203.0.113.9', 'ana@example.com', T0);
		const rows = await db.select().from(attemptCounter);
		expect(JSON.stringify(rows)).not.toContain('ana@example.com');
	});

	it('giving back with nothing to give is harmless', async () => {
		await expect(checks().giveBack(db, '203.0.113.99', 'a@b.c')).resolves.toBeUndefined();
	});
});
