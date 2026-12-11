/*
 * Savings goals on the server (ADR-0032): a deposit lowers the safe-to-spend number at once, as a
 * logged expense does, until a newer balance is read; it is refused when bigger than the number or
 * when the number is zero or below; a withdrawal leaves the number alone; removing a deposit that
 * still counts gives it back. Every goal and entry is the person's own.
 *
 * The household is the fixture of checkinLogged.test.ts: balance 1,500.00 as of Fri 2026-10-02, and
 * today Fri 2026-10-16. The number without goals is worked out by the engine and read first; each
 * test says what it should become from that.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { goalEntry, owner } from '#lib/server/db/schema.ts';
import { countingDeposits } from './goalDeposits.ts';
import {
	addGoal,
	checkGoal,
	depositToGoal,
	getGoal,
	listGoalEntries,
	removeGoal,
	removeGoalEntry,
	setGoalReached,
	withdrawFromGoal
} from './goals.ts';
import { computeSafe } from './home.ts';
import { seedHousehold } from './seed.ts';
import { setBalance } from './store.ts';

const NOW = new Date('2026-10-16T12:00:00Z');
const LATER = new Date('2026-10-16T13:00:00Z');

async function household(balance = 150000) {
	const db = await freshDb();
	await db.insert(owner).values([{ id: 1 }, { id: 2, email: 'two@example.test' }]);
	await seedHousehold(db, { production: false, now: NOW, loans: false });
	await setBalance(db, 1, minor(balance), d('2026-10-02'), new Date('2026-10-02T12:00:00Z'));
	const made = await addGoal(db, 1, { name: 'Kayak', target: minor(500000), targetOn: null }, NOW);
	if (!made.ok) throw new Error(made.problem);
	return { db, goalId: made.id };
}

type Db = Awaited<ReturnType<typeof household>>['db'];

const number = async (db: Db, at = NOW) => {
	const c = await computeSafe(db, 1, at);
	if (c.state !== 'ready') throw new Error(`no number: ${c.state}`);
	return c.result.amount;
};

describe('TSK-63f12e a deposit lowers the number at once, until a newer balance', () => {
	it('takes exactly the deposit off, and the goal shows it saved', async () => {
		const { db, goalId } = await household();
		const before = await number(db);
		expect(before).toBeGreaterThan(20000);
		expect(await depositToGoal(db, 1, goalId, '200.00', NOW)).toEqual({ ok: true });
		expect(await number(db)).toBe(before - 20000);
		expect((await getGoal(db, 1, goalId))?.saved).toBe(20000);
		expect((await countingDeposits(db, 1)).total).toBe(20000);
	});

	it('stops counting once a newer balance is read: the money is no longer in the account', async () => {
		const { db, goalId } = await household();
		await depositToGoal(db, 1, goalId, '200.00', NOW);
		// The new balance, read after the deposit, is already 200.00 lower.
		await setBalance(db, 1, minor(130000), d('2026-10-16'), LATER);
		expect((await countingDeposits(db, 1)).total).toBe(0);
		// Still saved in the goal: only the number stopped taking it off.
		expect((await getGoal(db, 1, goalId))?.saved).toBe(20000);
	});

	it('counts against a balance of the same day only when made after it was read (ADR-0012)', async () => {
		const { db, goalId } = await household();
		await setBalance(db, 1, minor(150000), d('2026-10-16'), new Date('2026-10-16T11:00:00Z'));
		await db.insert(goalEntry).values([
			{
				ownerId: 1,
				goalId,
				kind: 'deposit',
				amountMinor: 1000,
				onDay: '2026-10-16',
				loggedAt: '2026-10-16T10:00:00.000Z'
			},
			{
				ownerId: 1,
				goalId,
				kind: 'deposit',
				amountMinor: 3000,
				onDay: '2026-10-16',
				loggedAt: '2026-10-16T11:30:00.000Z'
			}
		]);
		expect((await countingDeposits(db, 1)).total).toBe(3000);
	});
});

describe('TSK-63f12e a deposit is refused when the number cannot take it', () => {
	it('refuses more than the number, and saves nothing', async () => {
		const { db, goalId } = await household();
		const before = await number(db);
		const tooMuch = ((before + 100) / 100).toFixed(2);
		const refused = await depositToGoal(db, 1, goalId, tooMuch, NOW);
		expect(refused).toMatchObject({ ok: false, problem: expect.stringMatching(/more than your/) });
		expect(await listGoalEntries(db, 1, goalId)).toEqual([]);
		expect(await number(db)).toBe(before);
		// Exactly the number is fine, and leaves it at zero.
		expect(await depositToGoal(db, 1, goalId, (before / 100).toFixed(2), NOW)).toEqual({
			ok: true
		});
		expect(await number(db)).toBe(0);
		// At zero, nothing more goes in.
		expect(await depositToGoal(db, 1, goalId, '0.01', NOW)).toMatchObject({
			ok: false,
			problem: expect.stringMatching(/only while it is above zero/)
		});
	});

	it('refuses when the number is below zero', async () => {
		// Pay landed since the balance, so it takes an overdrawn account to put the number below zero.
		const { db, goalId } = await household(-200000);
		expect(await number(db)).toBeLessThan(0);
		expect(await depositToGoal(db, 1, goalId, '1.00', NOW)).toMatchObject({
			ok: false,
			problem: expect.stringMatching(/only while it is above zero/)
		});
	});

	it('refuses a goal marked reached, a bad amount, and another person’s goal', async () => {
		const { db, goalId } = await household();
		expect(await depositToGoal(db, 1, goalId, 'abc', NOW)).toMatchObject({ ok: false });
		expect(await depositToGoal(db, 2, goalId, '1.00', NOW)).toEqual({ ok: false, notFound: true });
		await setGoalReached(db, 1, goalId, true, NOW);
		expect(await depositToGoal(db, 1, goalId, '1.00', NOW)).toMatchObject({
			ok: false,
			problem: expect.stringMatching(/marked reached/)
		});
	});
});

describe('TSK-709934 a withdrawal leaves the number alone; removing a deposit gives it back', () => {
	it('takes money out without moving the number, never more than is saved', async () => {
		const { db, goalId } = await household();
		await depositToGoal(db, 1, goalId, '200.00', NOW);
		const after = await number(db);
		expect(await withdrawFromGoal(db, 1, goalId, '50.00', NOW)).toEqual({ ok: true });
		expect(await number(db)).toBe(after);
		expect((await getGoal(db, 1, goalId))?.saved).toBe(15000);
		expect(await withdrawFromGoal(db, 1, goalId, '150.01', NOW)).toMatchObject({
			ok: false,
			problem: expect.stringMatching(/Take out .* or less/)
		});
	});

	it('removes a counting deposit and gives it back; refuses while a withdrawal needs it', async () => {
		const { db, goalId } = await household();
		const before = await number(db);
		await depositToGoal(db, 1, goalId, '200.00', NOW);
		await withdrawFromGoal(db, 1, goalId, '50.00', NOW);
		const [withdrawal, deposit] = await listGoalEntries(db, 1, goalId);
		expect(deposit?.kind).toBe('deposit');
		expect(await removeGoalEntry(db, 1, goalId, deposit!.id)).toMatchObject({
			ok: false,
			problem: expect.stringMatching(/Remove that first/)
		});
		expect(await removeGoalEntry(db, 1, goalId, withdrawal!.id)).toEqual({ ok: true });
		expect(await removeGoalEntry(db, 1, goalId, deposit!.id)).toEqual({ ok: true });
		expect(await number(db)).toBe(before);
	});

	it('removing the goal gives back its deposits that still count', async () => {
		const { db, goalId } = await household();
		const before = await number(db);
		await depositToGoal(db, 1, goalId, '120.00', NOW);
		expect(await removeGoal(db, 2, goalId)).toBe(false);
		expect(await removeGoal(db, 1, goalId)).toBe(true);
		expect(await number(db)).toBe(before);
		expect(await db.select().from(goalEntry)).toEqual([]);
	});
});

describe('TSK-9c6982 a goal’s form is checked in plain words', () => {
	const today = d('2026-10-16');
	it('needs a name and an amount, and a date after today if one is given', () => {
		expect(checkGoal({ name: ' New   phone ', target: '1,200', date: '' }, today)).toEqual({
			ok: true,
			value: { name: 'New phone', target: 120000, targetOn: null }
		});
		expect(checkGoal({ name: '', target: '0', date: '2026-10-16' }, today)).toEqual({
			ok: false,
			problems: {
				name: 'Give the goal a name, like New phone.',
				target: expect.any(String),
				date: 'Choose a day after today, or leave it empty.'
			}
		});
	});
});
