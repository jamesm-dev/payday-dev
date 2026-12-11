/**
 * TSK-89ee29 migration 0009 adds the `paid_part` table and two columns on `payment_confirmation`
 * (`paid_minor`, `carries`). It only adds: a database that already holds a budget comes out of it with
 * every row as it was, every mark still a whole mark, every answer with `paid_minor` null and
 * `carries` false, and the same number.
 *
 * The app's code writes the new columns, so it cannot put a household into a database that lacks
 * them. The household is restored into a database migrated to the end, and its rows are copied
 * straight into one cut off after 0008 (a copy of the migrations folder), as raw SQL.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listFinished, listOutstanding } from '#lib/server/money/checkin.ts';
import { exportBackup, restoreBackup } from '#lib/server/money/fullBackup.ts';
import { computeSafe } from '#lib/server/money/home.ts';
import {
	listCarryAnswers,
	listItems,
	listPaidParts,
	paidOccurrences,
	standingPaidMarks
} from '#lib/server/money/store.ts';
import { MIGRATIONS_FOLDER, openDatabase, rowsOf, type Db, type Opened } from './open.ts';
import { paidMark, paymentConfirmation } from './schema.ts';

const NOW = new Date('2026-10-31T12:00:00Z');
const FIXTURE = readFileSync(join(import.meta.dirname, 'fixtures', 'backup-v2.json'), 'utf8');

let to0008: string;
const opened: Opened[] = [];

/** The migrations up to and including 0008: the folder as it stood before this phase. */
function cutAt0008(): string {
	const dir = mkdtempSync(join(tmpdir(), 'payday-0008-'));
	cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
	rmSync(join(dir, '0009_part_payments.sql'));
	const journalFile = join(dir, 'meta', '_journal.json');
	const journal = JSON.parse(readFileSync(journalFile, 'utf8'));
	journal.entries = journal.entries.filter((e: { idx: number }) => e.idx <= 8);
	writeFileSync(journalFile, JSON.stringify(journal));
	return dir;
}

async function open(folder?: string): Promise<Db> {
	const one = await openDatabase('memory://', folder ? { migrationsFolder: folder } : {});
	opened.push(one);
	return one.db;
}

/** Parents before children. */
const COPY_ORDER = [
	'owner',
	'account',
	'schedule_item',
	'loan',
	'check_in',
	'occurrence_override',
	'paid_mark',
	'expense',
	'payment_confirmation',
	'loan_balance'
];

/** Every row of these, as text and without the columns 0009 and later add, in a fixed order. */
async function rawRows(db: Db): Promise<Record<string, string>> {
	const out: Record<string, string> = {};
	for (const table of COPY_ORDER) {
		out[table] = rowsOf<{ rows: string }>(
			await db.execute(
				sql.raw(
					`select coalesce(jsonb_agg(to_jsonb(t) - 'paid_minor' - 'carries' - 'from_elsewhere' - 'tag_id' - 'saved_minor' order by t.id), '[]')::text as rows from payday.${table} t`
				)
			)
		)[0]!.rows;
	}
	return out;
}

/** Copies the household as it stands (old columns only) into a database that lacks the new ones. */
async function copyOld(from: Db, to: Db) {
	for (const table of COPY_ORDER) {
		const rows = rowsOf<{ j: unknown }>(
			await from.execute(
				sql.raw(
					`select to_jsonb(t) - 'paid_minor' - 'carries' - 'from_elsewhere' - 'tag_id' - 'saved_minor' as j from payday.${table} t order by t.id`
				)
			)
		);
		for (const { j } of rows) {
			await to.execute(
				sql`insert into payday.${sql.raw(table)} select * from jsonb_populate_record(null::payday.${sql.raw(table)}, ${JSON.stringify(j)}::jsonb)`
			);
		}
	}
}

/**
 * The backup without its stamps. The starter tags a restore gives an older file are stamped with
 * the file's time, and those migration 0012 gives an existing person with the migration's: the same
 * tags, made at different moments.
 */
async function exportedWithoutStamps(db: Db) {
	const doc = await exportBackup(db, 1, NOW);
	return {
		...doc,
		exportedAt: '',
		backupId: '',
		tags: doc.tags.map((t) => ({ ...t, createdAt: '' }))
	};
}

async function figures(db: Db) {
	const items = await listItems(db, 1);
	return {
		safe: await computeSafe(db, 1, NOW),
		checkIns: await listFinished(db, 1),
		marks: await db.select().from(paidMark),
		standing: await standingPaidMarks(db, 1, items, 'UTC'),
		paid: [...(await paidOccurrences(db, 1, items))].sort(),
		outstanding: await listOutstanding(db, 1, items),
		carryAnswers: await listCarryAnswers(db, 1, items),
		parts: await listPaidParts(db, 1, items, 'UTC'),
		exported: await exportedWithoutStamps(db)
	};
}

beforeAll(() => {
	to0008 = cutAt0008();
});

afterAll(async () => {
	await Promise.all(opened.map((o) => o.close()));
	rmSync(to0008, { recursive: true, force: true });
});

describe('TSK-89ee29 migration 0009 on a database that holds a budget', () => {
	it('keeps every row, every mark whole, every answer old, and the number', async () => {
		const reference = await open();
		await reference.execute(sql`insert into payday.owner (id) values (1)`);
		await restoreBackup(reference, 1, FIXTURE);
		// An old "did not go out" answer too, beside the fixture's "paid" one.
		const [answered] = await reference.select().from(paymentConfirmation);
		await reference.insert(paymentConfirmation).values({
			checkInId: answered!.checkInId,
			itemId: answered!.itemId,
			originalDate: '2026-09-01',
			dueDate: '2026-09-01',
			amountMinor: 1234,
			status: 'missed'
		});
		const expected = await figures(reference);
		expect(expected.marks.length).toBeGreaterThan(0);
		expect(expected.checkIns.length).toBeGreaterThan(0);
		expect(expected.safe.state).toBe('ready');

		const db = await open(to0008);
		const columns = rowsOf<{ column_name: string }>(
			await db.execute(
				sql`select column_name from information_schema.columns where table_schema = 'payday' and table_name = 'payment_confirmation'`
			)
		);
		expect(columns.map((c) => c.column_name)).not.toContain('carries');
		await copyOld(reference, db);
		const rowsAt0008 = await rawRows(db);
		expect(rowsAt0008).toEqual(await rawRows(reference));
		await migrate(db as never, { migrationsFolder: MIGRATIONS_FOLDER });

		// Not one existing row changed.
		expect(await rawRows(db)).toEqual(rowsAt0008);
		// Every answer reads as it did: no amount, nothing carrying.
		const answers = await db.select().from(paymentConfirmation);
		expect(answers.length).toBeGreaterThan(1);
		expect(answers.every((a) => a.paidMinor === null && a.carries === false)).toBe(true);
		// There are no parts, and every mark is still a whole mark.
		expect(rowsOf(await db.execute(sql`select 1 from payday.paid_part`))).toEqual([]);
		const after = await figures(db);
		expect(after.parts).toEqual([]);
		expect(after.carryAnswers).toEqual([]);
		expect(after.outstanding.length).toBeGreaterThan(0);
		// The same number, marks, answers and export as a database that was migrated to the end first.
		expect(after).toEqual(expected);
	});

	it('refuses a part of nothing, and an amount of nothing on an answer', async () => {
		const db = await open();
		await db.execute(sql`insert into payday.owner (id) values (1)`);
		await expect(
			db.execute(
				sql`insert into payday.paid_part (item_id, original_date, amount_minor) values (1, '2026-11-01', 0)`
			)
		).rejects.toThrow();
		await db.execute(
			sql`insert into payday.paid_part (item_id, original_date, amount_minor) values (1, '2026-11-01', 5)`
		);
		await db.execute(
			sql`insert into payday.paid_part (item_id, original_date, amount_minor) values (1, '2026-11-01', 6)`
		);
		await db.execute(
			sql`insert into payday.check_in (id, owner_id, started_at, as_of) values (1, 1, 'x', '2026-11-01')`
		);
		await expect(
			db.execute(
				sql`insert into payday.payment_confirmation (check_in_id, item_id, original_date, due_date, amount_minor, status, paid_minor) values (1, 1, '2026-11-01', '2026-11-01', 10, 'missed', 0)`
			)
		).rejects.toThrow();
	});

	it('leaves paid_mark one mark per payment, as the old code needs', async () => {
		const db = await open();
		await db.execute(
			sql`insert into payday.paid_mark (item_id, original_date) values (1, '2026-11-01')`
		);
		await expect(
			db.execute(
				sql`insert into payday.paid_mark (item_id, original_date) values (1, '2026-11-01')`
			)
		).rejects.toThrow();
	});
});
