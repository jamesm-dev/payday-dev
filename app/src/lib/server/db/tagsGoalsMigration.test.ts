/**
 * TSK-0f7eb8 / TSK-5dffde migrations 0012 and 0013 add tags (ADR-0031) and goals (ADR-0032). A
 * database that already holds people, bills and expenses comes out of them with no goals, each person
 * with the starter tags in the starter order (TSK-2d61fd), and every bill, loan payment and expense
 * tagged General; pay carries none. 0013 also moves 0012's one tag per row into the tag lists, and
 * makes a bill an open loan is linked to a loan payment (ADR-0036).
 *
 * The rows go in as raw SQL into a database cut off after 0011 or 0012 (a copy of the migrations
 * folder), then the rest of the migrations run on it.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc, sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STARTER_TAGS } from '#lib/server/money/tags.ts';
import { MIGRATIONS_FOLDER, openDatabase, rowsOf, type Db, type Opened } from './open.ts';
import { expenseTag, goal, goalEntry, itemTag, scheduleItem, tag } from './schema.ts';

let to0011: string;
let to0012: string;
const opened: Opened[] = [];

/** The migrations up to and including `last`: 11 is the folder as it stood before Phase 15. */
function cutAt(last: number): string {
	const dir = mkdtempSync(join(tmpdir(), `payday-${last}-`));
	cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
	const journalFile = join(dir, 'meta', '_journal.json');
	const journal = JSON.parse(readFileSync(journalFile, 'utf8'));
	for (const e of journal.entries as { idx: number; tag: string }[]) {
		if (e.idx > last) rmSync(join(dir, `${e.tag}.sql`));
	}
	journal.entries = journal.entries.filter((e: { idx: number }) => e.idx <= last);
	writeFileSync(journalFile, JSON.stringify(journal));
	return dir;
}

async function open(folder: string): Promise<Db> {
	const one = await openDatabase('memory://', { migrationsFolder: folder });
	opened.push(one);
	return one.db;
}

beforeAll(() => {
	to0011 = cutAt(11);
	to0012 = cutAt(12);
});

afterAll(async () => {
	await Promise.all(opened.map((o) => o.close()));
	rmSync(to0011, { recursive: true, force: true });
	rmSync(to0012, { recursive: true, force: true });
});

/** The names of the tags on each schedule item and each expense, by id. */
async function tagNames(db: Db) {
	const names = new Map((await db.select().from(tag)).map((t) => [t.id, t.name]));
	const on = (links: { on: number; tagId: number }[]) => {
		const by: Record<number, string[]> = {};
		for (const l of links.sort((a, b) => a.tagId - b.tagId)) {
			(by[l.on] ??= []).push(names.get(l.tagId)!);
		}
		return by;
	};
	return {
		items: on(await db.select({ on: itemTag.itemId, tagId: itemTag.tagId }).from(itemTag)),
		expenses: on(
			await db.select({ on: expenseTag.expenseId, tagId: expenseTag.tagId }).from(expenseTag)
		)
	};
}

describe('TSK-0f7eb8 migration 0012 on a database that holds people', () => {
	it('gives each person the starter tags, General on every bill and expense, no goal', async () => {
		const db = await open(to0011);
		await db.execute(
			sql`insert into payday.owner (id, email) values (1, 'one@example.com'), (2, 'two@example.com')`
		);
		await db.execute(sql`select setval('payday.owner_id_seq', 2)`);
		await db.execute(
			sql`insert into payday.account (id, owner_id, name) values (1, 1, 'Main'), (2, 2, 'Main')`
		);
		await db.execute(sql`
			insert into payday.schedule_item (id, account_id, kind, name, amount_minor, rule_kind, rule_day, starts_on)
			values (1, 1, 'bill', 'Rent', 1200000, 'monthly', 1, '2026-01-01'),
				(2, 1, 'income', 'Pay', 3000000, 'monthly', 15, '2026-01-01'),
				(3, 2, 'loan-payment', 'Card', 500000, 'monthly', 20, '2026-01-01')`);
		await db.execute(sql`
			insert into payday.expense (owner_id, amount_minor, note, spent_on, logged_at, updated_at)
			values (2, 15000, 'Lunch', '2026-12-01', '2026-12-01T04:00:00.000Z', '2026-12-01T04:00:00.000Z')`);

		await migrate(db as never, { migrationsFolder: MIGRATIONS_FOLDER });

		const tags = await db.select().from(tag).orderBy(asc(tag.id));
		for (const ownerId of [1, 2]) {
			expect(tags.filter((t) => t.ownerId === ownerId).map((t) => t.name)).toEqual([
				...STARTER_TAGS
			]);
		}
		const on = await tagNames(db);
		// Rent and the card's payment get General; pay gets nothing.
		expect(on.items).toEqual({ 1: ['General'], 3: ['General'] });
		expect(Object.values(on.expenses)).toEqual([['General']]);
		// The General each gets is their own.
		const general = (ownerId: number) =>
			tags.find((t) => t.ownerId === ownerId && t.name === 'General')!.id;
		expect(
			(await db.select().from(itemTag)).sort((a, b) => a.itemId - b.itemId).map((l) => l.tagId)
		).toEqual([general(1), general(2)]);
		expect((await db.select().from(expenseTag)).map((l) => l.tagId)).toEqual([general(2)]);
		expect(await db.select().from(goal)).toEqual([]);
		expect(await db.select().from(goalEntry)).toEqual([]);
	});

	it('0013 keeps a tag 0012 saved, adds General only where none was, makes a linked bill a loan payment', async () => {
		const db = await open(to0012);
		await db.execute(sql`insert into payday.owner (id, email) values (1, 'one@example.com')`);
		await db.execute(sql`select setval('payday.owner_id_seq', 1)`);
		await db.execute(sql`insert into payday.account (id, owner_id, name) values (1, 1, 'Main')`);
		// A person made after 0012 ran gets their starter tags from the app; two of them do here.
		await db.execute(
			sql`insert into payday.tag (id, owner_id, name) values (1, 1, 'General'), (2, 1, 'Health')`
		);
		const health = { id: 2 };
		await db.execute(sql`
			insert into payday.schedule_item (id, account_id, kind, name, amount_minor, rule_kind, rule_day, starts_on, tag_id)
			values (1, 1, 'bill', 'Doctor', 150000, 'monthly', 3, '2026-01-01', ${health.id}),
				(2, 1, 'bill', 'Phone', 99900, 'monthly', 9, '2026-01-01', null),
				(3, 1, 'bill', 'Old card', 400000, 'monthly', 12, '2026-01-01', null),
				(4, 1, 'bill', 'Car plan', 700000, 'monthly', 25, '2026-01-01', null)`);
		await db.execute(sql`
			insert into payday.loan (owner_id, type, name, balance_minor, balance_as_of, schedule_item_id, closed_at)
			values (1, 'card', 'Visa', 3000000, '2026-12-01', 3, null),
				(1, 'installment', 'Car', 0, '2026-12-01', 4, '2026-12-02T00:00:00.000Z')`);
		await db.execute(sql`
			insert into payday.expense (id, owner_id, amount_minor, note, spent_on, logged_at, updated_at, tag_id)
			values (1, 1, 15000, 'Pills', '2026-12-01', '2026-12-01T04:00:00.000Z', '2026-12-01T04:00:00.000Z', ${health.id}),
				(2, 1, 9000, 'Snack', '2026-12-01', '2026-12-01T05:00:00.000Z', '2026-12-01T05:00:00.000Z', null)`);

		await migrate(db as never, { migrationsFolder: MIGRATIONS_FOLDER });

		const on = await tagNames(db);
		expect(on.items).toEqual({
			1: ['Health'],
			2: ['General'],
			3: ['General'],
			4: ['General']
		});
		expect(on.expenses).toEqual({ 1: ['Health'], 2: ['General'] });
		// The open loan's bill is a loan payment now; the paid-off loan's stays a bill.
		const kinds = (await db.select().from(scheduleItem).orderBy(asc(scheduleItem.id))).map(
			(i) => i.kind
		);
		expect(kinds).toEqual(['bill', 'bill', 'loan-payment', 'bill']);
		// 0012's single columns are gone.
		const columns = await db.execute(sql`
			select table_name, column_name from information_schema.columns
			where table_schema = 'payday' and column_name = 'tag_id' order by table_name`);
		expect(rowsOf<{ table_name: string }>(columns).map((r) => r.table_name)).toEqual([
			'expense_tag',
			'item_tag'
		]);
	});

	it('refuses a second tag of the same name in another case, for the same person only', async () => {
		const db = await open(MIGRATIONS_FOLDER);
		await db.execute(
			sql`insert into payday.owner (id, email) values (1, 'one@example.com'), (2, 'two@example.com')`
		);
		await db.insert(tag).values({ ownerId: 1, name: 'Pets' });
		await db.insert(tag).values({ ownerId: 2, name: 'pets' });
		await expect(db.insert(tag).values({ ownerId: 1, name: 'PETS' })).rejects.toThrow();
	});
});
