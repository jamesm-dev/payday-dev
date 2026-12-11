/*
 * TSK-89ee29 backups carry part payments (ADR-0034): version 4 holds every part and, on each answer,
 * `paidMinor` and `carries`. Versions 1 to 3 restore with no parts, `paidMinor` null and `carries`
 * false. Fixture household: rent 2 (due Nov 1), phone 3, card 4; now Fri 2026-10-16 at noon, UTC.
 */
import { describe, expect, it } from 'vitest';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { carryPayment, checkIn, owner, paymentConfirmation } from '#lib/server/db/schema.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import {
	backupText,
	BackupRefused,
	BACKUP_VERSION,
	exportBackup,
	restoreBackup
} from './fullBackup.ts';
import { seedHousehold } from './seed.ts';
import { addPaidPart, listCarryAnswers, listItems, listPaidParts, setBalance } from './store.ts';

const T0 = new Date('2026-10-16T12:00:00Z');

async function household() {
	const db = await freshDb();
	await db.insert(owner).values({ id: 1 });
	await seedHousehold(db, { production: false, now: T0, loans: false });
	await setBalance(db, 1, minor(150000), d('2026-10-02'), new Date('2026-10-02T09:00:00Z'));
	await addPaidPart(
		db,
		1,
		{ itemId: 2, originalDate: d('2026-11-01'), amount: minor(50000), shownLeft: minor(120000) },
		T0
	);
	await addPaidPart(
		db,
		1,
		{ itemId: 2, originalDate: d('2026-11-01'), amount: minor(20000), shownLeft: minor(70000) },
		new Date('2026-10-17T08:00:00Z')
	);
	const [row] = await db
		.insert(checkIn)
		.values({
			ownerId: 1,
			startedAt: '2026-10-16T11:00:00.000Z',
			finishedAt: '2026-10-16T11:30:00.000Z',
			asOf: '2026-10-16'
		})
		.returning({ id: checkIn.id });
	await db.insert(paymentConfirmation).values([
		{
			checkInId: row.id,
			itemId: 3,
			originalDate: '2026-10-15',
			dueDate: '2026-10-15',
			amountMinor: 4500,
			status: 'missed',
			carries: true
		},
		{
			checkInId: row.id,
			itemId: 4,
			originalDate: '2026-10-28',
			dueDate: '2026-10-28',
			amountMinor: 6000,
			status: 'missed',
			paidMinor: 2000,
			carries: true
		},
		{
			checkInId: row.id,
			itemId: 5,
			originalDate: '2026-10-31',
			dueDate: '2026-10-31',
			amountMinor: 5500,
			status: 'paid'
		}
	]);
	return db;
}
type Db = Awaited<ReturnType<typeof household>>;

type Row = Record<string, unknown>;
type Doc = { version: number; paidParts?: Row[]; paymentConfirmations: Row[] };

/** The same rows without these keys. */
const without = (rows: Row[], ...keys: string[]) =>
	rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));

const withDoc = async (db: Db, edit: (doc: Doc) => void) => {
	const doc = JSON.parse(backupText(await exportBackup(db, 1, T0)));
	edit(doc);
	return JSON.stringify(doc);
};

const refusal = async (db: Db, text: string) => {
	try {
		await restoreBackup(db, 1, text, undefined, { allowOtherAccount: true });
	} catch (e) {
		if (e instanceof BackupRefused) return e.message;
		throw e;
	}
	return null;
};

describe('TSK-89ee29 version 4 backups carry parts and carrying answers', () => {
	it('is version 4, and holds every part and the two new columns', async () => {
		const db = await household();
		const doc = await exportBackup(db, 1, T0);
		expect(BACKUP_VERSION).toBe(5);
		expect(doc.version).toBe(5);
		expect(doc.paidParts.map((p) => [p.itemId, p.originalDate, p.amountMinor])).toEqual([
			[2, '2026-11-01', 50000],
			[2, '2026-11-01', 20000]
		]);
		expect(doc.paymentConfirmations.map((c) => [c.status, c.paidMinor, c.carries])).toEqual([
			['missed', null, true],
			['missed', 2000, true],
			['paid', null, false]
		]);
	});

	it('round-trips, and two exports differ only in exportedAt', async () => {
		const db = await household();
		const one = backupText(await exportBackup(db, 1, T0));
		const two = backupText(await exportBackup(db, 1, new Date('2026-10-20T00:00:00Z')));
		expect(two.replace('2026-10-20T00:00:00.000Z', T0.toISOString())).toBe(one);

		const partsBefore = await listPaidParts(db, 1, await listItems(db, 1), 'UTC');
		const answersBefore = await listCarryAnswers(db, 1, await listItems(db, 1));
		await restoreBackup(db, 1, one);
		// Every row has a new id, so the rows are compared by what they say.
		const say = (rows: Row[]) => without(rows, 'id', 'itemId', 'checkInId');
		const again = await exportBackup(db, 1, T0);
		const first = JSON.parse(one);
		expect(say(again.paidParts)).toEqual(say(first.paidParts));
		expect(say(again.paymentConfirmations)).toEqual(say(first.paymentConfirmations));
		expect(again.paidParts).toHaveLength(2);
		const items = await listItems(db, 1);
		const sansIds = (xs: object[]) => without(xs as Row[], 'id', 'itemId');
		expect(sansIds(await listPaidParts(db, 1, items, 'UTC'))).toEqual(sansIds(partsBefore));
		expect(sansIds(await listCarryAnswers(db, 1, items))).toEqual(sansIds(answersBefore));
		expect(answersBefore).toHaveLength(2);
	});

	it('refuses a part with no amount, or whose bill is not in the file', async () => {
		const db = await household();
		const before = backupText(await exportBackup(db, 1, T0));
		for (const [edit, words] of [
			[(d: Doc) => (d.paidParts![0].amountMinor = 0), /above zero/],
			[(d: Doc) => (d.paidParts![0].itemId = 999), /not in the file/],
			[(d: Doc) => (d.paymentConfirmations[1].paidMinor = 0), /above zero/],
			[(d: Doc) => delete d.paidParts, /paidParts is missing/],
			[(d: Doc) => (d.paidParts![0].itemId = 1), /part on pay/],
			[(d: Doc) => (d.paymentConfirmations[1].carries = false), /not a part answer/],
			[(d: Doc) => (d.paymentConfirmations[2].paidMinor = 100), /not a part answer/]
		] as const) {
			expect(await refusal(db, await withDoc(db, edit))).toMatch(words);
		}
		expect(backupText(await exportBackup(db, 1, T0))).toBe(before);
	});
});

describe('TSK-89ee29 a version 3 file restores with no parts and nothing carrying', () => {
	it('gives paidMinor null and carries false, and no parts', async () => {
		const db = await household();
		const v3 = await withDoc(db, (doc) => {
			doc.version = 3;
			delete doc.paidParts;
			for (const c of doc.paymentConfirmations) {
				delete c.paidMinor;
				delete c.carries;
			}
		});
		expect(await refusal(db, v3)).toBeNull();
		const got = await exportBackup(db, 1, T0);
		expect(got.version).toBe(5);
		expect(got.paidParts).toEqual([]);
		expect(got.paymentConfirmations).toHaveLength(3);
		expect(got.paymentConfirmations.every((c) => c.paidMinor === null && !c.carries)).toBe(true);
		expect(await listCarryAnswers(db, 1, await listItems(db, 1))).toEqual([]);
	});
});

describe('TSK-89ee29 a backup carries what updates paid on unpaid lines', () => {
	async function withCarryRow() {
		const db = await household();
		const [row] = await db.select({ id: checkIn.id }).from(checkIn);
		await db.insert(carryPayment).values({
			ownerId: 1,
			checkInId: row.id,
			itemId: 3,
			sourceDate: '2026-10-15',
			amountMinor: 700
		});
		return db;
	}

	it('exports the row, restores it, and a second export says the same', async () => {
		const db = await withCarryRow();
		const one = await exportBackup(db, 1, T0);
		expect(one.carryPayments.map((c) => [c.itemId, c.sourceDate, c.amountMinor])).toEqual([
			[3, '2026-10-15', 700]
		]);
		await restoreBackup(db, 1, backupText(one));
		const again = await exportBackup(db, 1, T0);
		expect(again.carryPayments).toHaveLength(1);
		expect(without(again.carryPayments, 'id', 'itemId', 'checkInId')).toEqual(
			without(one.carryPayments, 'id', 'itemId', 'checkInId')
		);
		// The carried amount reaches the engine's answers after a restore.
		const answers = await listCarryAnswers(db, 1, await listItems(db, 1));
		expect(answers.map((a) => a.paidLater ?? 0)).toContain(700);
	});

	it('a version 4 file made before the array existed still restores, with none', async () => {
		const db = await withCarryRow();
		const text = await withDoc(db, (doc) => {
			delete (doc as Record<string, unknown>).carryPayments;
		});
		expect(await refusal(db, text)).toBeNull();
		expect((await exportBackup(db, 1, T0)).carryPayments).toEqual([]);
	});

	it('refuses a row for a bill or check-in that is not in the file, a negative amount, or a repeat', async () => {
		const db = await withCarryRow();
		const rows = (d: Doc) => (d as unknown as { carryPayments: Row[] }).carryPayments;
		for (const [edit, words] of [
			[(d: Doc) => (rows(d)[0].itemId = 999), /not in the file/],
			[(d: Doc) => (rows(d)[0].checkInId = 999), /not in the file/],
			[(d: Doc) => (rows(d)[0].amountMinor = -1), /whole number|zero|negative|at least/i],
			[(d: Doc) => rows(d).push({ ...rows(d)[0] }), /more than once|twice|same/i]
		] as const) {
			expect(await refusal(db, await withDoc(db, edit))).toMatch(words);
		}
	});
});
