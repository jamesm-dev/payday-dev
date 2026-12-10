/**
 * TSK-89ee29 the whole backup, end to end: a budget holding everything recent work added (part
 * payments, carried amounts, expenses with a phone's receipt, groups, optional marks, loans) is taken
 * as a file and restored into a second, empty database. Every row must come back, and every column of
 * every table the file covers must be in the file, so a column added to the schema without being
 * added here (or named below as left out on purpose) fails this test.
 */
import { eq, getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import * as schema from '#lib/server/db/schema.ts';
import {
	account,
	carryPayment,
	checkIn,
	expense,
	goal,
	goalEntry,
	loan,
	loanBalance,
	occurrenceOverride,
	owner,
	paidMark,
	paidPart,
	paymentConfirmation,
	scheduleItem,
	tag
} from '#lib/server/db/schema.ts';
import { extraDb, freshDb } from '#lib/server/db/testing.ts';
import { addExpense, addExpenseOnce } from './expenses.ts';
import { backupText, exportBackup, restoreBackup, type BackupDocument } from './fullBackup.ts';
import { seedHousehold } from './seed.ts';
import { setBalance, setItemLabels } from './store.ts';
import { insertStarterTags } from './tags.ts';

const NOW = new Date('2026-10-16T12:00:00Z');

/** The same document with every id replaced by its place in its table, and the owner's marker dropped. */
function byPlace(doc: BackupDocument) {
	const place = (rows: { id: number }[]) => new Map(rows.map((r, i) => [r.id, i + 1]));
	const maps: Record<string, Map<number, number>> = {
		accountId: place(doc.accounts),
		itemId: place(doc.scheduleItems),
		scheduleItemId: place(doc.scheduleItems),
		checkInId: place(doc.checkIns),
		loanId: place(doc.loans),
		goalId: place(doc.goals)
	};
	const tagPlace = place(doc.tags);
	const out: Record<string, unknown> = { ...doc, backupId: '', exportedAt: '' };
	for (const [key, rows] of Object.entries(doc)) {
		if (!Array.isArray(rows)) continue;
		out[key] = (rows as Record<string, unknown>[]).map((r, i) => {
			const row: Record<string, unknown> = { ...r, id: i + 1 };
			for (const [ref, map] of Object.entries(maps)) {
				if (ref in row && row[ref] !== null) row[ref] = map.get(row[ref] as number);
			}
			if (Array.isArray(row.tagIds))
				row.tagIds = (row.tagIds as number[]).map((t) => tagPlace.get(t));
			return row;
		});
	}
	return out;
}

describe('TSK-89ee29 a full backup round-trips everything recent work added', () => {
	async function household() {
		const db = await freshDb();
		await db.insert(owner).values({ id: 1 });
		await insertStarterTags(db, 1);
		await seedHousehold(db, { production: false, now: NOW });
		await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
		const items = await db.select().from(scheduleItem).orderBy(scheduleItem.id);
		const bills = items.filter((i) => i.kind === 'bill');
		const [rent, phone] = bills;
		// Groups and an optional mark: only labels, but they must survive.
		await db
			.update(scheduleItem)
			.set({ groupName: 'GCash', optional: true })
			.where(eq(scheduleItem.id, phone.id));
		await db.update(scheduleItem).set({ groupName: 'Bank' }).where(eq(scheduleItem.id, rent.id));
		// Tags (ADR-0031): two on the rent, one of them the person's own, made from the form.
		await setItemLabels(db, 1, rent.id, { group: 'Bank', optional: false, tags: ['Home', 'Pets'] });
		// Paid early from somewhere else (TSK-f91355): the choice must survive.
		await db
			.insert(paidMark)
			.values({ itemId: phone.id, originalDate: '2026-11-01', fromElsewhere: true });
		// Part payments paid early, two on one bill, one of them from somewhere else.
		await db.insert(paidPart).values([
			{ itemId: rent.id, originalDate: '2026-11-01', amountMinor: 50000 },
			{ itemId: rent.id, originalDate: '2026-11-01', amountMinor: 20000, fromElsewhere: true }
		]);
		// Expenses: one with a note, one without, one that came from a phone's queue (so it has a receipt).
		await addExpense(
			db,
			1,
			{ amount: minor(1250), note: 'Lunch', spentOn: d('2026-10-15'), tags: ['Food', 'Fun'] },
			NOW
		);
		await addExpense(db, 1, { amount: minor(300), note: '', spentOn: d('2026-10-16') }, NOW);
		await addExpenseOnce(
			db,
			1,
			{ amount: minor(777), note: 'Queued', spentOn: d('2026-10-16') },
			'3f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
			NOW
		);
		// A finished check-in with a paid answer, a part answer that carries, and one that carries all of it.
		const [done] = await db
			.insert(checkIn)
			.values({
				ownerId: 1,
				startedAt: '2026-10-16T11:00:00.000Z',
				finishedAt: '2026-10-16T11:30:00.000Z',
				balanceReadAt: '2026-10-16T11:10:00.000Z',
				durationSeconds: 1800,
				currentStep: 'done',
				payLanded: true,
				payAmountMinor: 185000,
				balanceMinor: 230000,
				expectedMinor: 231000,
				spentMinor: 1000,
				loggedMinor: 1550,
				savedMinor: 5000,
				asOf: '2026-10-16'
			})
			.returning();
		await db.insert(paymentConfirmation).values([
			{
				checkInId: done.id,
				itemId: rent.id,
				originalDate: '2026-10-01',
				dueDate: '2026-10-01',
				amountMinor: 90000,
				status: 'paid'
			},
			{
				checkInId: done.id,
				itemId: phone.id,
				originalDate: '2026-10-15',
				dueDate: '2026-10-15',
				amountMinor: 4500,
				status: 'missed',
				paidMinor: 2000,
				carries: true
			},
			{
				checkInId: done.id,
				itemId: bills[2].id,
				originalDate: '2026-10-12',
				dueDate: '2026-10-12',
				amountMinor: 3000,
				status: 'missed',
				carries: true
			}
		]);
		// An open check-in too (one unfinished is allowed), then a later update that paid on a carried amount.
		const [later] = await db
			.insert(checkIn)
			.values({ ownerId: 1, startedAt: '2026-10-30T09:00:00.000Z', asOf: '2026-10-30' })
			.returning();
		await db.insert(carryPayment).values([
			{
				ownerId: 1,
				checkInId: later.id,
				itemId: phone.id,
				sourceDate: '2026-10-15',
				amountMinor: 700
			},
			{
				ownerId: 1,
				checkInId: later.id,
				itemId: bills[2].id,
				sourceDate: '2026-10-12',
				amountMinor: 0
			}
		]);
		// Loans: the seeded ones, with a balance each confirmed at the check-in and one entered by hand.
		const loans = await db.select().from(loan).orderBy(loan.id);
		await db.insert(loanBalance).values([
			{
				loanId: loans[0].id,
				checkInId: done.id,
				asOf: '2026-10-16',
				balanceMinor: 90000,
				source: 'check-in',
				readAt: '2026-10-16T11:20:00.000Z'
			},
			{ loanId: loans[1].id, asOf: '2026-10-01', balanceMinor: 45000, source: 'entered' }
		]);
		await db
			.update(loan)
			.set({ closedAt: '2026-10-20T08:00:00.000Z' })
			.where(eq(loan.id, loans[2].id));
		// A goal with money put in and taken out (ADR-0032), and one reached.
		const [aim] = await db
			.insert(goal)
			.values({
				ownerId: 1,
				name: 'Kayak',
				targetMinor: 120000,
				targetOn: '2027-06-30',
				createdAt: '2026-10-01T08:00:00.000Z',
				updatedAt: '2026-10-01T08:00:00.000Z'
			})
			.returning();
		await db.insert(goal).values({
			ownerId: 1,
			name: 'Bike',
			targetMinor: 5000,
			reachedAt: '2026-10-10T08:00:00.000Z',
			createdAt: '2026-10-01T08:00:00.000Z',
			updatedAt: '2026-10-10T08:00:00.000Z'
		});
		await db.insert(goalEntry).values([
			{
				ownerId: 1,
				goalId: aim.id,
				kind: 'deposit',
				amountMinor: 6000,
				onDay: '2026-10-16',
				loggedAt: '2026-10-16T10:00:00.000Z'
			},
			{
				ownerId: 1,
				goalId: aim.id,
				kind: 'withdrawal',
				amountMinor: 1000,
				onDay: '2026-10-16',
				loggedAt: '2026-10-16T10:30:00.000Z'
			}
		]);
		return db;
	}

	it('restores into an empty database with every row and every column as they were', async () => {
		const db = await household();
		const doc = await exportBackup(db, 1, NOW);

		// The data this test is about is really in the file.
		expect(doc.version).toBe(5);
		for (const key of [
			'accounts',
			'scheduleItems',
			'overrides',
			'paidMarks',
			'paidParts',
			'expenses',
			'checkIns',
			'paymentConfirmations',
			'carryPayments',
			'loans',
			'loanBalances',
			'tags',
			'goals',
			'goalEntries'
		] as const) {
			expect(doc[key].length, key).toBeGreaterThan(0);
		}
		const tagName = new Map(doc.tags.map((t) => [t.id, t.name]));
		expect(doc.tags.map((t) => t.name)).toContain('Pets');
		expect(
			doc.scheduleItems.find((i) => i.groupName === 'Bank')!.tagIds.map((t) => tagName.get(t))
		).toEqual(['Home', 'Pets']);
		expect(doc.expenses.map((e) => e.tagIds.map((t) => tagName.get(t)))).toEqual([
			['Food', 'Fun'],
			['General'],
			['General']
		]);
		expect(doc.checkIns.map((c) => c.savedMinor)).toContain(5000);
		expect(doc.scheduleItems.some((i) => i.groupName === 'GCash' && i.optional)).toBe(true);
		expect(doc.paymentConfirmations.map((c) => c.paidMinor)).toContain(2000);
		expect(doc.carryPayments.map((c) => c.amountMinor)).toEqual([700, 0]);
		expect(doc.expenses).toHaveLength(3);
		expect(doc.paidMarks.map((m) => m.fromElsewhere)).toEqual([true]);
		expect(doc.paidParts.map((p) => p.fromElsewhere)).toEqual([false, true]);
		expect(doc.loans.some((l) => l.closedAt !== null)).toBe(true);

		const text = backupText(doc);
		const other = await extraDb();
		await other.insert(owner).values({ id: 1 });
		const got = await restoreBackup(other, 1, text, undefined, { allowOtherAccount: true });
		expect(got.expenses).toBe(3);

		expect(byPlace(await exportBackup(other, 1, NOW))).toEqual(byPlace(doc));
	});

	it('names every column of every table it covers, and every table it leaves out is on purpose', async () => {
		const db = await household();
		const doc = await exportBackup(db, 1, NOW);
		const keysOf = (rows: object[]) => new Set(Object.keys(rows[0]));
		// table -> the rows the file holds for it, and the columns that are not in each row.
		// The fourth list is the keys a row carries that are not columns of its table: an item's and an
		// expense's tags, which are rows of `item_tag` and `expense_tag`.
		const covered: [object, object[], string[], string[]?][] = [
			[account, doc.accounts, ['ownerId']],
			[tag, doc.tags, ['ownerId']],
			[scheduleItem, doc.scheduleItems, [], ['tagIds']],
			[occurrenceOverride, doc.overrides, []],
			[paidMark, doc.paidMarks, []],
			[paidPart, doc.paidParts, []],
			[expense, doc.expenses, ['ownerId'], ['tagIds']],
			[checkIn, doc.checkIns, ['ownerId']],
			[paymentConfirmation, doc.paymentConfirmations, []],
			[carryPayment, doc.carryPayments, ['ownerId']],
			[loan, doc.loans, ['ownerId']],
			[loanBalance, doc.loanBalances, []],
			[goal, doc.goals, ['ownerId']],
			[goalEntry, doc.goalEntries, ['ownerId']]
		];
		for (const [table, rows, owned, extra = []] of covered) {
			const name = getTableName(table as PgTable);
			const cols = Object.keys(getTableColumns(table as PgTable)).filter((c) => !owned.includes(c));
			expect([...keysOf(rows)].filter((k) => !extra.includes(k)).sort(), name).toEqual(cols.sort());
		}
		// The owner row: its budget settings travel; the rest is sign-in or bookkeeping.
		expect(Object.keys(doc.settings).sort()).toEqual(
			['currency', 'reminderTime', 'setupStep', 'timeZone'].sort()
		);
		const ownerLeftOut = [
			'id',
			'passwordHash', // sign-in
			'lastBackupAt', // the backup's own bookkeeping, kept across a restore
			'createdAt',
			'email', // sign-in
			'webauthnUserId', // sign-in
			'backupId', // carried as the file's `backupId` marker, never written back
			'googleSub' // sign-in, never in a backup
		];
		expect(
			Object.keys(getTableColumns(owner)).filter(
				(c) => !ownerLeftOut.includes(c) && !(c in doc.settings)
			)
		).toEqual([]);

		// Every table in the schema is either covered above or named here as left out on purpose.
		const leftOut = new Set([
			'owner', // its settings are in `settings`
			'passkey',
			'session',
			'recovery_code',
			'auth_challenge',
			'attempt_counter',
			'one_time_slot', // sign-in state (ADR-0013, ADR-0018)
			// The ids phones made, so a send repeated is saved once (ADR-0029). Start over leaves them and
			// so does a restore: a removed expense must not come back from an old copy still in flight.
			'expense_receipt',
			// Carried as `tagIds` on each schedule item and expense (ADR-0031), checked just above.
			'item_tag',
			'expense_tag'
		]);
		const names = Object.values(schema as Record<string, unknown>)
			.filter((t): t is PgTable => is(t, PgTable))
			.map((t) => getTableName(t));
		const coveredNames = covered.map(([t]) => getTableName(t as PgTable));
		expect(names.filter((n) => !coveredNames.includes(n) && !leftOut.has(n))).toEqual([]);
	});
});
