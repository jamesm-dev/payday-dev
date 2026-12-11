/**
 * Tags (ADR-0031): a person's own words for what a bill or an expense was for. Each person starts
 * with the starter list, as ordinary rows they may rename or remove, and may add their own. A bill,
 * a loan payment or an expense carries any number of them, General when none is chosen. Every
 * function is scoped to one owner, and an id that is not theirs finds nothing.
 *
 * Forms and the phone's queue send tags by name (`tagIdsFor`): a name the person has is that tag,
 * in any case; a new one becomes a tag. Removing a tag takes it off everything that carried it: the
 * foreign keys remove the links in the same statement (migration 0013).
 */
import { and, asc, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { MAX_TAG, text } from '#lib/checks.ts';
import { lockOwner } from '#lib/server/db/lock.ts';
import type { Db } from '#lib/server/db/open.ts';
import { expense, expenseTag, itemTag, tag } from '#lib/server/db/schema.ts';

/**
 * Every person starts with these, in this order (migration 0012 gave them to everyone before it).
 * The first, General, is what a bill or expense gets when none is chosen.
 */
export const STARTER_TAGS = [
	'General',
	'Food',
	'Home',
	'Transport',
	'Health',
	'Business',
	'Travel',
	'Family',
	'Fun'
] as const;

export { MAX_TAG };
/** The tag a bill or expense gets when none is chosen, found by name ignoring case. */
export const GENERAL = 'General';
/** The most tags one person keeps: far more than a list anyone scrolls, small enough to stay quick. */
export const MAX_TAGS = 50;

export type Tag = { id: number; name: string };
export type TagUse = Tag & { bills: number; expenses: number };

/** Gives a new person the starter tags. Called where the person is made (`insertOwner`). */
export async function insertStarterTags(db: Db, ownerId: number): Promise<void> {
	await db.insert(tag).values(STARTER_TAGS.map((name) => ({ ownerId, name })));
}

/** The person's tags, in the order they were made: the starter list first, then their own. */
export function listTags(db: Db, ownerId: number): Promise<Tag[]> {
	return db
		.select({ id: tag.id, name: tag.name })
		.from(tag)
		.where(eq(tag.ownerId, ownerId))
		.orderBy(asc(tag.id));
}

/** The person's tags with how many bills (loan payments included) and expenses carry each. */
export async function listTagUse(db: Db, ownerId: number): Promise<TagUse[]> {
	const tags = await listTags(db, ownerId);
	const bills = await db
		.select({ tagId: itemTag.tagId, n: count() })
		.from(itemTag)
		.innerJoin(tag, eq(tag.id, itemTag.tagId))
		.where(eq(tag.ownerId, ownerId))
		.groupBy(itemTag.tagId);
	const expenses = await db
		.select({ tagId: expenseTag.tagId, n: count() })
		.from(expenseTag)
		.innerJoin(tag, eq(tag.id, expenseTag.tagId))
		.where(eq(tag.ownerId, ownerId))
		.groupBy(expenseTag.tagId);
	const billsBy = new Map(bills.map((b) => [b.tagId, Number(b.n)]));
	const expensesBy = new Map(expenses.map((e) => [e.tagId, Number(e.n)]));
	return tags.map((t) => ({
		...t,
		bills: billsBy.get(t.id) ?? 0,
		expenses: expensesBy.get(t.id) ?? 0
	}));
}

export async function getTag(db: Db, ownerId: number, id: number): Promise<Tag | null> {
	const [row] = await db
		.select({ id: tag.id, name: tag.name })
		.from(tag)
		.where(and(eq(tag.id, id), eq(tag.ownerId, ownerId)));
	return row ?? null;
}

/** The person's tags with these names, ignoring case. */
const named = (db: Db, ownerId: number, names: readonly string[]) =>
	db
		.select({ id: tag.id, name: tag.name })
		.from(tag)
		.where(
			and(
				eq(tag.ownerId, ownerId),
				sql`lower(${tag.name}) in (${sql.join(
					names.map((n) => sql`lower(${n})`),
					sql`, `
				)})`
			)
		);

export type TagIds = { ok: true; ids: number[] } | { ok: false; problem: string };

/** New tags for a bill or expense would pass the most a person keeps. The message is for the form. */
export class TagRefused extends Error {}

const tooMany = `You have ${MAX_TAGS} tags, the most Payday keeps. Use one you have, or remove one in Settings first.`;

/**
 * The ids of the person's tags with these names, in the order given; a name they do not have yet
 * becomes a tag. No names gives General, or nothing if the person removed it. Run it under the owner
 * lock, inside the transaction that saves the links, so a tag removed a moment before is not linked.
 *
 * Past the most tags a person keeps, a form is refused; a `lenient` caller (an expense a phone kept
 * offline, which must still arrive) gets only the names that are already tags.
 */
export async function tagIdsFor(
	db: Db,
	ownerId: number,
	names: readonly string[],
	lenient = false
): Promise<TagIds> {
	const wanted = names.length > 0 ? names : [GENERAL];
	const found = await named(db, ownerId, wanted);
	const missing = wanted.filter(
		(n) => !found.some((f) => f.name.toLowerCase() === n.toLowerCase())
	);
	if (names.length > 0 && missing.length > 0) {
		const [{ n }] = await db.select({ n: count() }).from(tag).where(eq(tag.ownerId, ownerId));
		if (Number(n) + missing.length <= MAX_TAGS) {
			await db
				.insert(tag)
				.values(missing.map((name) => ({ ownerId, name })))
				.onConflictDoNothing();
		} else if (!lenient) return { ok: false, problem: tooMany };
	}
	const rows = missing.length > 0 && names.length > 0 ? await named(db, ownerId, wanted) : found;
	const rank = (name: string) => {
		const i = wanted.findIndex((w) => w.toLowerCase() === name.toLowerCase());
		return i < 0 ? wanted.length : i;
	};
	return { ok: true, ids: rows.sort((a, b) => rank(a.name) - rank(b.name)).map((r) => r.id) };
}

/** Puts exactly these tags on a bill or loan payment. The ids come from `tagIdsFor`. */
export async function setItemTags(db: Db, itemId: number, ids: readonly number[]): Promise<void> {
	await db.delete(itemTag).where(eq(itemTag.itemId, itemId));
	if (ids.length > 0) await db.insert(itemTag).values(ids.map((tagId) => ({ itemId, tagId })));
}

/** Puts exactly these tags on an expense. The ids come from `tagIdsFor`. */
export async function setExpenseTags(
	db: Db,
	expenseId: number,
	ids: readonly number[]
): Promise<void> {
	await db.delete(expenseTag).where(eq(expenseTag.expenseId, expenseId));
	if (ids.length > 0) {
		await db.insert(expenseTag).values(ids.map((tagId) => ({ expenseId, tagId })));
	}
}

/** The names of the tags on one bill or loan payment of the person's, oldest tag first. */
export async function itemTagNames(db: Db, ownerId: number, itemId: number): Promise<string[]> {
	const rows = await db
		.select({ name: tag.name })
		.from(itemTag)
		.innerJoin(tag, eq(tag.id, itemTag.tagId))
		.where(and(eq(itemTag.itemId, itemId), eq(tag.ownerId, ownerId)))
		.orderBy(asc(tag.id));
	return rows.map((r) => r.name);
}

/** The names of the tags on each of these expenses of the person's, oldest tag first. */
export async function expenseTagNames(
	db: Db,
	ownerId: number,
	expenseIds: readonly number[]
): Promise<Map<number, string[]>> {
	const out = new Map<number, string[]>();
	if (expenseIds.length === 0) return out;
	const rows = await db
		.select({ expenseId: expenseTag.expenseId, name: tag.name })
		.from(expenseTag)
		.innerJoin(tag, eq(tag.id, expenseTag.tagId))
		.where(and(inArray(expenseTag.expenseId, [...expenseIds]), eq(tag.ownerId, ownerId)))
		.orderBy(asc(tag.id));
	for (const r of rows) out.set(r.expenseId, [...(out.get(r.expenseId) ?? []), r.name]);
	return out;
}

/**
 * The tags of the expense logged last: where the expense form's tags start, so a person logging
 * lunch after lunch does not choose Food again. Empty when nothing is logged yet.
 */
export async function lastUsedTags(db: Db, ownerId: number): Promise<string[]> {
	const [last] = await db
		.select({ id: expense.id })
		.from(expense)
		.where(eq(expense.ownerId, ownerId))
		.orderBy(desc(expense.loggedAt), desc(expense.id))
		.limit(1);
	return last ? ((await expenseTagNames(db, ownerId, [last.id])).get(last.id) ?? []) : [];
}

export type TagName = { ok: true; name: string } | { ok: false; problem: string };

/** A tag's name: trimmed, inner spaces made single, 1 to 30 characters. */
export function checkTagName(raw: unknown): TagName {
	const name = text(raw).replace(/\s+/g, ' ');
	if (!name) return { ok: false, problem: 'Type a name for the tag, like Pets.' };
	if (name.length > MAX_TAG) {
		return { ok: false, problem: `Use ${MAX_TAG} letters or fewer.` };
	}
	return { ok: true, name };
}

/** Another of the person's tags with this name, ignoring case. */
async function sameName(db: Db, ownerId: number, name: string, except?: number) {
	const [row] = await db
		.select({ name: tag.name })
		.from(tag)
		.where(
			and(
				eq(tag.ownerId, ownerId),
				sql`lower(${tag.name}) = lower(${name})`,
				except === undefined ? undefined : ne(tag.id, except)
			)
		)
		.limit(1);
	return row ?? null;
}

const taken = (name: string) => `You already have a tag called ${name}.`;

export type TagSaved = { ok: true; tag: Tag } | { ok: false; problem: string };

/** Adds a tag. Under the owner lock, so two at once cannot both take the same name. */
export async function addTag(db: Db, ownerId: number, raw: unknown): Promise<TagSaved> {
	const checked = checkTagName(raw);
	if (!checked.ok) return checked;
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const other = await sameName(tx, ownerId, checked.name);
		if (other) return { ok: false as const, problem: taken(other.name) };
		const [{ n }] = await tx.select({ n: count() }).from(tag).where(eq(tag.ownerId, ownerId));
		if (Number(n) >= MAX_TAGS) {
			return {
				ok: false as const,
				problem: `You have ${MAX_TAGS} tags, the most Payday keeps. Remove one you no longer use first.`
			};
		}
		const [row] = await tx
			.insert(tag)
			.values({ ownerId, name: checked.name })
			.returning({ id: tag.id, name: tag.name });
		return { ok: true as const, tag: row! };
	});
}

/**
 * Renames a tag; its bills and expenses keep it. Changing only the case ("food" to "Food") is a
 * rename like any other. Null when the tag is not the person's.
 */
export async function renameTag(
	db: Db,
	ownerId: number,
	id: number,
	raw: unknown
): Promise<TagSaved | null> {
	const checked = checkTagName(raw);
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		if (!(await getTag(tx, ownerId, id))) return null;
		if (!checked.ok) return checked;
		const other = await sameName(tx, ownerId, checked.name, id);
		if (other) return { ok: false as const, problem: taken(other.name) };
		const [row] = await tx
			.update(tag)
			.set({ name: checked.name })
			.where(and(eq(tag.id, id), eq(tag.ownerId, ownerId)))
			.returning({ id: tag.id, name: tag.name });
		return { ok: true as const, tag: row! };
	});
}

/**
 * Removes a tag. Its bills and expenses stay, with their other tags: the foreign keys take this one
 * off in the same statement. Under the owner lock, which every writer that saves tags on an item
 * also takes, so an item is never saved with a tag removed a moment before. Returns the removed
 * tag, or null.
 */
export async function removeTag(db: Db, ownerId: number, id: number): Promise<Tag | null> {
	return db.transaction(async (tx) => {
		await lockOwner(tx, ownerId);
		const [row] = await tx
			.delete(tag)
			.where(and(eq(tag.id, id), eq(tag.ownerId, ownerId)))
			.returning({ id: tag.id, name: tag.name });
		return row ?? null;
	});
}
