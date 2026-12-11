/*
 * Tags (ADR-0031, amended 2026-12-07): a bill, a loan payment or an expense carries any number of
 * the person's tags, typed by name with commas between them; General when none is chosen; a new
 * name becomes a tag; and every tag and link is the person's own.
 */
import { describe, expect, it } from 'vitest';
import { readTagNames } from '#lib/checks.ts';
import { parseCalDate as d } from '#lib/domain/dates.ts';
import { minor } from '#lib/domain/money.ts';
import { insertOwner } from '#lib/server/auth/passkeys.ts';
import { freshDb } from '#lib/server/db/testing.ts';
import { tag } from '#lib/server/db/schema.ts';
import { addExpense, addExpenseOnce, listExpenseDays, updateExpense } from './expenses.ts';
import { addItem, setItemLabels } from './store.ts';
import {
	MAX_TAGS,
	STARTER_TAGS,
	TagRefused,
	addTag,
	expenseTagNames,
	itemTagNames,
	lastUsedTags,
	listTagUse,
	listTags,
	removeTag,
	renameTag,
	tagIdsFor
} from './tags.ts';

const NOW = new Date('2026-12-07T09:00:00Z');

/** Two people made the way sign-up makes them, each with the starter tags. */
async function twoPeople() {
	const db = await freshDb();
	const one = (await insertOwner(db, 'scrypt$x', 'one@example.test', NOW)).ownerId;
	const two = (await insertOwner(db, 'scrypt$x', 'two@example.test', NOW)).ownerId;
	return { db, one, two };
}

const bill = (db: Awaited<ReturnType<typeof freshDb>>, ownerId: number, name = 'Rent') =>
	addItem(db, ownerId, {
		kind: 'bill',
		name,
		amount: minor(120000),
		rule: { kind: 'monthly', day: 1 },
		startsOn: d('2026-01-01')
	}).then((i) => Number(i.id));

const spend = (tags?: string[]) => ({
	amount: minor(1500),
	note: 'Lunch',
	spentOn: d('2026-12-07'),
	...(tags === undefined ? {} : { tags })
});

describe('TSK-0f7eb8 the tag field reads names with commas between them', () => {
	it('trims, makes inner spaces single, drops empty ones, and keeps each name once', () => {
		expect(readTagNames('  Food ,  Eating   out,, food , FUN ')).toEqual({
			ok: true,
			value: ['Food', 'Eating out', 'FUN']
		});
		expect(readTagNames('')).toEqual({ ok: true, value: [] });
		expect(readTagNames(undefined)).toEqual({ ok: true, value: [] });
	});

	it('refuses a name over 30 letters, and more than 10 tags, in plain words', () => {
		expect(readTagNames('x'.repeat(31))).toEqual({
			ok: false,
			problems: { tags: 'Keep each tag to 30 letters or fewer.' }
		});
		const eleven = Array.from({ length: 11 }, (_, i) => `T${i}`).join(',');
		expect(readTagNames(eleven)).toEqual({
			ok: false,
			problems: { tags: 'Use 10 tags or fewer.' }
		});
	});
});

describe('TSK-0f7eb8 names become the person’s own tags', () => {
	it('finds a tag in any case, in the order given, and makes one that is new', async () => {
		const { db, one } = await twoPeople();
		const found = await tagIdsFor(db, one, ['pets', 'health', 'FOOD']);
		expect(found.ok).toBe(true);
		const names = new Map((await listTags(db, one)).map((t) => [t.id, t.name]));
		expect(found.ok && found.ids.map((id) => names.get(id))).toEqual(['pets', 'Health', 'Food']);
		expect((await listTags(db, one)).map((t) => t.name)).toEqual([...STARTER_TAGS, 'pets']);
	});

	it('gives General for none, and nothing once the person removed General', async () => {
		const { db, one } = await twoPeople();
		const general = (await listTags(db, one)).find((t) => t.name === 'General')!;
		expect(await tagIdsFor(db, one, [])).toEqual({ ok: true, ids: [general.id] });
		await removeTag(db, one, general.id);
		expect(await tagIdsFor(db, one, [])).toEqual({ ok: true, ids: [] });
	});

	it('never links another person’s tag: the same name is each person’s own', async () => {
		const { db, one, two } = await twoPeople();
		const added = await addTag(db, one, 'Periwinkle');
		const theirs = await tagIdsFor(db, two, ['periwinkle']);
		expect(theirs.ok && theirs.ids).not.toContain(added.ok && added.tag.id);
		const twosTags = await listTags(db, two);
		expect(twosTags.map((t) => t.name)).toContain('periwinkle');
		expect(theirs.ok && theirs.ids).toEqual([twosTags.at(-1)!.id]);
	});

	it(`refuses new names past ${MAX_TAGS} tags, unless the expense was kept on a phone`, async () => {
		const { db, one } = await twoPeople();
		await db.insert(tag).values(
			Array.from({ length: MAX_TAGS - STARTER_TAGS.length }, (_, i) => ({
				ownerId: one,
				name: `Mine ${i}`
			}))
		);
		const refused = await tagIdsFor(db, one, ['Food', 'Brand new']);
		expect(refused).toMatchObject({ ok: false, problem: expect.stringContaining('50 tags') });
		const lenient = await tagIdsFor(db, one, ['Food', 'Brand new'], true);
		const food = (await listTags(db, one)).find((t) => t.name === 'Food')!.id;
		expect(lenient).toEqual({ ok: true, ids: [food] });
		await expect(addExpense(db, one, spend(['Brand new']), NOW)).rejects.toThrow(TagRefused);
		await addExpenseOnce(
			db,
			one,
			spend(['Brand new', 'Food']),
			'3f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
			NOW
		);
		const [day] = await listExpenseDays(db, one);
		expect(
			(await expenseTagNames(db, one, [day!.expenses[0]!.id])).get(day!.expenses[0]!.id)
		).toEqual(['Food']);
	});
});

describe('TSK-0f7eb8 bills and expenses carry several tags, General by default', () => {
	it('starts a bill at General, saves its tags, replaces them, and leaves them when none are sent', async () => {
		const { db, one } = await twoPeople();
		const rent = await bill(db, one);
		// Added anywhere (guided setup too), a bill starts with General; pay with nothing.
		expect(await itemTagNames(db, one, rent)).toEqual(['General']);
		const pay = await addItem(db, one, {
			kind: 'income',
			name: 'Pay',
			amount: minor(300000),
			rule: { kind: 'monthly', day: 15 },
			startsOn: d('2026-01-01')
		});
		expect(await itemTagNames(db, one, Number(pay.id))).toEqual([]);
		await setItemLabels(db, one, rent, { group: null, optional: false, tags: ['Home', 'Family'] });
		expect(await itemTagNames(db, one, rent)).toEqual(['Home', 'Family']);
		await setItemLabels(db, one, rent, { group: 'Bank', optional: false, tags: [] });
		expect(await itemTagNames(db, one, rent)).toEqual(['General']);
		// Pay sends none at all: the tags stay as they are.
		await setItemLabels(db, one, rent, { group: 'Bank', optional: true });
		expect(await itemTagNames(db, one, rent)).toEqual(['General']);
	});

	it('logs and changes an expense’s tags; one queued before tags gets General', async () => {
		const { db, one } = await twoPeople();
		const lunch = await addExpense(db, one, spend(['Food', 'Fun']), NOW);
		expect((await expenseTagNames(db, one, [lunch.id])).get(lunch.id)).toEqual(['Food', 'Fun']);
		await updateExpense(db, one, lunch.id, spend(['Travel']), NOW);
		expect((await expenseTagNames(db, one, [lunch.id])).get(lunch.id)).toEqual(['Travel']);
		const old = await addExpense(db, one, spend(), NOW);
		expect((await expenseTagNames(db, one, [old.id])).get(old.id)).toEqual(['General']);
	});

	it('starts the next expense at the tags of the one logged last', async () => {
		const { db, one } = await twoPeople();
		expect(await lastUsedTags(db, one)).toEqual([]);
		await addExpense(db, one, spend(['Food']), NOW);
		await addExpense(db, one, spend(['Transport', 'Business']), new Date('2026-12-07T10:00:00Z'));
		expect(await lastUsedTags(db, one)).toEqual(['Transport', 'Business']);
	});
});

describe('TSK-2d61fd Settings › Tags: rename and remove reach everything that carries the tag', () => {
	it('counts where each is used, shows a rename everywhere, and a removal takes it off', async () => {
		const { db, one, two } = await twoPeople();
		const rent = await bill(db, one);
		await setItemLabels(db, one, rent, { group: null, optional: false, tags: ['Home', 'Pets'] });
		const lunch = await addExpense(db, one, spend(['Pets']), NOW);
		const pets = (await listTagUse(db, one)).find((t) => t.name === 'Pets')!;
		expect(pets).toMatchObject({ bills: 1, expenses: 1 });

		expect(await renameTag(db, one, pets.id, 'Animals')).toMatchObject({ ok: true });
		expect(await itemTagNames(db, one, rent)).toEqual(['Home', 'Animals']);

		// Another person cannot rename or remove it.
		expect(await renameTag(db, two, pets.id, 'Mine')).toBeNull();
		expect(await removeTag(db, two, pets.id)).toBeNull();

		expect(await removeTag(db, one, pets.id)).toMatchObject({ name: 'Animals' });
		expect(await itemTagNames(db, one, rent)).toEqual(['Home']);
		expect((await expenseTagNames(db, one, [lunch.id])).get(lunch.id)).toBeUndefined();
	});
});
