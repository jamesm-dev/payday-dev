import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	customType,
	date,
	index,
	integer,
	pgSchema,
	primaryKey,
	text,
	uniqueIndex
} from 'drizzle-orm/pg-core';

/*
 * Every amount is an integer in minor units (`*_minor`, ADR-0007), held as a 64-bit `bigint` read
 * back as a JavaScript number (ADR-0017). Every date without a time is a `date` read as the string
 * `YYYY-MM-DD`, in the owner's time zone. Every instant is `text` in exactly
 * `YYYY-MM-DDTHH:MM:SS.sssZ`: the app compares instants as strings, and the backup file carries them
 * verbatim, so the column must not reshape them.
 *
 * Every table lives in the `payday` schema, never `public`: Supabase's data API serves `public`
 * only, so it cannot reach these tables (ADR-0014).
 */

export const payday = pgSchema('payday');

/** The current instant in the app's own text form, `2026-11-02T06:53:59.583Z`. */
const now = sql`to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** A money amount: integer minor units, 64-bit, a plain number in TypeScript. */
const money = (name: string) => bigint(name, { mode: 'number' });

/** A calendar date, read and written as `YYYY-MM-DD`. */
const day = (name: string) => date(name, { mode: 'string' });

/** Raw bytes. postgres-js hands back a Buffer and PGlite a Uint8Array; both are Uint8Arrays. */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
	dataType: () => 'bytea',
	fromDriver: (value) => new Uint8Array(value)
});

/** A generated whole-number id. "By default" so a test or a restore may still name one. */
const id = () => integer('id').primaryKey().generatedByDefaultAsIdentity();

/**
 * One person and their budget (ADR-0006, ADR-0010, ADR-0022). Owner 1 is the first registration, with
 * its id named by hand; everyone after signs up with an email and gets the next id.
 */
export const owner = payday.table(
	'owner',
	{
		id: id(),
		/**
		 * The password as a self-describing scrypt string (see server/auth/password.ts). Null for an
		 * owner who registered before passwords existed; they set one after signing in another way.
		 */
		passwordHash: text('password_hash'),
		/** ISO 4217, set during first-run setup. */
		currency: text('currency'),
		/** IANA zone, set during first-run setup; "today" is computed in it. */
		timeZone: text('time_zone'),
		/** The first-run setup step to resume at; null once setup is finished. */
		setupStep: text('setup_step').default('welcome'),
		/** `HH:MM` in the owner's time zone: the time of the alarm on each payday in the calendar file. */
		reminderTime: text('reminder_time').notNull().default('09:00'),
		/**
		 * When the owner last downloaded a full backup (ISO, UTC). Not budget data: Start over and a
		 * restore both leave it alone, so "last downloaded" stays true across them.
		 */
		lastBackupAt: text('last_backup_at'),
		createdAt: text('created_at').notNull().default(now),
		/** The address they sign in with, as written by normaliseEmail (lower case). Null for owner 1 until set. */
		email: text('email'),
		/**
		 * The passkey user handle: the bytes WebAuthn gives an authenticator to tell people apart. Owner 1
		 * keeps `payday-owner` (the handle every passkey of theirs was made with); a new row gets 16 random bytes.
		 */
		webauthnUserId: bytea('webauthn_user_id')
			.notNull()
			.unique()
			.default(sql`decode(replace(gen_random_uuid()::text, '-', ''), 'hex')`),
		/** Whose a backup file is: random, never shown as a name, and the same on every device. */
		backupId: text('backup_id')
			.notNull()
			.unique()
			.default(sql`gen_random_uuid()::text`),
		/** Google's account number for this person (the `sub`), once they connect Google. Null for everyone else; never in a backup. */
		googleSub: text('google_sub')
	},
	(t) => [
		// One address, one person, however it is cased.
		uniqueIndex('owner_email_lower').on(sql`lower(${t.email})`),
		// One Google account, one person. Rows without one (null) can repeat.
		uniqueIndex('owner_google_sub').on(t.googleSub),
		// Every row with no address has the same key, so at most one such row can exist.
		uniqueIndex('owner_one_without_email')
			.on(sql`(${t.email} is null)`)
			.where(sql`${t.email} is null`)
	]
);

export const passkey = payday.table(
	'passkey',
	{
		/** The credential id, base64url. */
		id: text('id').primaryKey(),
		ownerId: integer('owner_id').notNull(),
		publicKey: bytea('public_key').notNull(),
		counter: money('counter').notNull().default(0),
		/** JSON array of the authenticator's transports, as reported at registration. */
		transports: text('transports'),
		deviceType: text('device_type'),
		backedUp: boolean('backed_up').notNull().default(false),
		/** A name the owner recognises, such as "iPhone". */
		nickname: text('nickname'),
		createdAt: text('created_at').notNull().default(now),
		lastUsedAt: text('last_used_at')
	},
	(t) => [index('passkey_owner').on(t.ownerId)]
);

/** Server sessions. The id is the SHA-256 of the cookie's token, so a leaked table is not a key. */
export const session = payday.table(
	'session',
	{
		id: text('id').primaryKey(),
		ownerId: integer('owner_id').notNull(),
		createdAt: text('created_at').notNull().default(now),
		lastSeenAt: text('last_seen_at').notNull().default(now),
		expiresAt: text('expires_at').notNull(),
		userAgent: text('user_agent'),
		/**
		 * Sign-in state that belongs to this session and ends with it (server/auth/stepUp.ts): when it
		 * last proved the owner is at the keyboard (the 5-minute confirmation), and when it was opened
		 * with a recovery code (the 10-minute window). Epoch milliseconds, because they are compared
		 * as numbers; null when it never happened.
		 */
		stepUpAt: bigint('step_up_at', { mode: 'number' }),
		recoveryAt: bigint('recovery_at', { mode: 'number' })
	},
	(t) => [index('session_owner').on(t.ownerId)]
);

/** One-time recovery codes, stored hashed; each signs in exactly once. */
export const recoveryCode = payday.table(
	'recovery_code',
	{
		id: id(),
		ownerId: integer('owner_id').notNull(),
		codeHash: text('code_hash').notNull().unique(),
		usedAt: text('used_at'),
		createdAt: text('created_at').notNull().default(now)
	},
	(t) => [index('recovery_code_owner').on(t.ownerId)]
);

/*
 * Sign-in state (ADR-0013): everything sign-in remembers between requests lives in the database,
 * because on Netlify any request may run in a fresh function instance. Unlike the rest of the
 * schema these instants are `bigint` epoch milliseconds, not text: the limiters and expiries compare
 * them as numbers, in SQL, in one atomic statement.
 */

/** WebAuthn challenges, single use and short lived. */
export const authChallenge = payday.table('auth_challenge', {
	id: text('id').primaryKey(),
	challenge: text('challenge').notNull(),
	/** register | authenticate | add-passkey | step-up */
	purpose: text('purpose').notNull(),
	/** The session (id) a step-up challenge is bound to; null for the others. */
	bound: text('bound'),
	/** Epoch ms after which it is not current. */
	expiresAt: bigint('expires_at', { mode: 'number' }).notNull()
});

/**
 * The sign-in limits (server/auth/rateLimit.ts, failureBrake.ts): one row per (scope, key). `stamps`
 * holds the epoch ms at which each counted event STOPS counting (the event's time plus its window,
 * or a held slot's lease), so "how many count now" is "how many stamps are in the future".
 * `until` is the newest stamp: the row is garbage once it has passed.
 */
export const attemptCounter = payday.table(
	'attempt_counter',
	{
		scope: text('scope').notNull(),
		key: text('key').notNull(),
		stamps: bigint('stamps', { mode: 'number' }).array().notNull(),
		until: bigint('until', { mode: 'number' }).notNull()
	},
	(t) => [
		primaryKey({ columns: [t.scope, t.key] }),
		index('attempt_counter_until').on(t.scope, t.until)
	]
);

/**
 * A value left for exactly one later read (server/auth/oneTimeSlot.ts), keyed by session id. The
 * value is sealed with a key derived from the session's cookie token, which the database never
 * holds, so a copy of this table reveals nothing.
 */
export const oneTimeSlot = payday.table('one_time_slot', {
	// Cascades, so the sealed codes go with their session on sign-out, sign-out everywhere and a
	// password change, not only when they expire.
	sessionId: text('session_id')
		.primaryKey()
		.references(() => session.id, { onDelete: 'cascade' }),
	sealed: text('sealed').notNull(),
	expiresAt: bigint('expires_at', { mode: 'number' }).notNull()
});

/** Where money is held. v1 shows one account; the table allows more. */
export const account = payday.table(
	'account',
	{
		id: id(),
		ownerId: integer('owner_id').notNull(),
		name: text('name').notNull(),
		balanceMinor: money('balance_minor'),
		/** The date the balance was true on; the home screen warns once it predates the last payday. */
		balanceAsOf: day('balance_as_of'),
		/**
		 * The moment the balance was saved (ADR-0012), not the day it was true on. An expense logged
		 * before it is already in the balance. Null for a balance saved before this column existed,
		 * which counts as before every expense.
		 */
		balanceSavedAt: text('balance_saved_at'),
		createdAt: text('created_at').notNull().default(now)
	},
	(t) => [index('account_owner').on(t.ownerId)]
);

/**
 * A person's own word for what a bill or an expense was for (ADR-0031): "Food", "Health". Each person
 * starts with the starter list as ordinary rows they may rename or remove. Unique per person ignoring
 * case. A bill or expense carries any number of them (`itemTag`, `expenseTag`); removing one takes it
 * off everything that carried it. Goes with the owner.
 */
export const tag = payday.table(
	'tag',
	{
		id: id(),
		ownerId: integer('owner_id')
			.notNull()
			.references(() => owner.id, { onDelete: 'cascade' }),
		/** At most 30 characters, trimmed. */
		name: text('name').notNull(),
		createdAt: text('created_at').notNull().default(now)
	},
	(t) => [uniqueIndex('tag_owner_name').on(t.ownerId, sql`lower(${t.name})`)]
);

/**
 * One thing the owner spent money on, logged on the day (Daily Expense Log). It lowers the
 * safe-to-spend number while it counts (ADR-0012); once a newer balance covers it, it is history.
 */
export const expense = payday.table(
	'expense',
	{
		id: id(),
		ownerId: integer('owner_id').notNull(),
		/** Always above zero. */
		amountMinor: money('amount_minor').notNull(),
		/** What it was for, free text of at most 60 characters. Optional. */
		note: text('note'),
		/** The day it was spent, in the owner's time zone. */
		spentOn: day('spent_on').notNull(),
		/** When it was logged. Never changes on edit: the counting rule compares it with the balance. */
		loggedAt: text('logged_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(t) => [index('expense_owner_spent_on').on(t.ownerId, t.spentOn)]
);

/**
 * Every expense id a phone made and the site received (ADR-0029). An expense logged with no signal
 * waits on the phone with an id it made there; when it is sent, perhaps more than once, the first
 * arrival writes this row in the same transaction as the expense, and any later one finds it and
 * saves nothing. Kept after the expense is changed or removed, so an old copy still in flight cannot
 * bring a removed expense back. No money and no note: only who and which id. Goes with the account.
 */
export const expenseReceipt = payday.table(
	'expense_receipt',
	{
		ownerId: integer('owner_id').notNull(),
		/** The id the phone made (`crypto.randomUUID()`), checked as one before it is stored. */
		clientId: text('client_id').notNull(),
		receivedAt: text('received_at').notNull()
	},
	(t) => [primaryKey({ columns: [t.ownerId, t.clientId] })]
);

/**
 * A repeating paycheck, bill or loan payment, entered once (Recurring Money Schedule). Maps onto
 * `Item` and `Rule` in `#lib/domain/schedule.ts`.
 */
export const scheduleItem = payday.table(
	'schedule_item',
	{
		id: id(),
		accountId: integer('account_id').notNull(),
		/** income | bill | loan-payment */
		kind: text('kind').notNull(),
		name: text('name').notNull(),
		amountMinor: money('amount_minor').notNull(),
		/** every14 | monthly | twiceMonthly | quarterly | yearly */
		ruleKind: text('rule_kind').notNull(),
		/** The anchor date, for every14, quarterly and yearly rules. */
		ruleAnchor: day('rule_anchor'),
		/** The day of the month, 1 to 31, for monthly rules. */
		ruleDay: integer('rule_day'),
		/** The second day of the month, for twiceMonthly rules (`ruleDay` is the first). */
		ruleDay2: integer('rule_day_2'),
		startsOn: day('starts_on').notNull(),
		endsOn: day('ends_on'),
		/** The owner's own group for it, such as "GCash"; null when ungrouped. Only a label. */
		groupName: text('group_name'),
		/** Something the owner may skip, marked `*` on the paycheck list. Still held back by the number. */
		optional: boolean('optional').notNull().default(false),
		/** The owner's main pay: the paydays are its dates. Old code never sets it (default false). */
		isMainPay: boolean('is_main_pay').notNull().default(false),
		createdAt: text('created_at').notNull().default(now),
		updatedAt: text('updated_at').notNull().default(now)
	},
	(t) => [
		index('schedule_item_account').on(t.accountId),
		// One main pay at a time: a rhythm change ends the old one before it adds the new one.
		uniqueIndex('schedule_item_one_active_main')
			.on(t.accountId)
			.where(sql`${t.isMainPay} and ${t.endsOn} is null`)
	]
);

/**
 * The tags on a bill or loan payment (ADR-0031): what it is for, as many as the owner likes. A group
 * says where it is paid from; a tag says what it is for. Pay never carries one. Always the owner's
 * own tags; goes with the item, and with the tag.
 */
export const itemTag = payday.table(
	'item_tag',
	{
		itemId: integer('item_id')
			.notNull()
			.references(() => scheduleItem.id, { onDelete: 'cascade' }),
		tagId: integer('tag_id')
			.notNull()
			.references(() => tag.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.itemId, t.tagId] }), index('item_tag_tag').on(t.tagId)]
);

/** The tags on an expense (ADR-0031), as `itemTag` is for a bill. */
export const expenseTag = payday.table(
	'expense_tag',
	{
		expenseId: integer('expense_id')
			.notNull()
			.references(() => expense.id, { onDelete: 'cascade' }),
		tagId: integer('tag_id')
			.notNull()
			.references(() => tag.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.expenseId, t.tagId] }), index('expense_tag_tag').on(t.tagId)]
);

/**
 * One payment the owner marked paid from the plan, before a check-in has asked about it. A mark
 * moves no money: the next check-in starts with it ticked, and that check-in's answer outranks it.
 */
export const paidMark = payday.table(
	'paid_mark',
	{
		id: id(),
		itemId: integer('item_id').notNull(),
		originalDate: day('original_date').notNull(),
		markedAt: text('marked_at').notNull().default(now),
		/** Paid from somewhere else than the account (ADR-0020, amended 2026-12-07). */
		fromElsewhere: boolean('from_elsewhere').notNull().default(false)
	},
	(t) => [uniqueIndex('paid_mark_occurrence').on(t.itemId, t.originalDate)]
);

/**
 * One part of a payment the owner paid early (ADR-0034): how much, and when. A payment may have
 * several; they never add up to more than is due. Whole-payment marks stay in `paid_mark`, so the
 * code that ran before this table still works against it.
 */
export const paidPart = payday.table(
	'paid_part',
	{
		id: id(),
		itemId: integer('item_id').notNull(),
		originalDate: day('original_date').notNull(),
		/** Always above zero. */
		amountMinor: money('amount_minor').notNull(),
		markedAt: text('marked_at').notNull().default(now),
		/** Paid from somewhere else than the account (ADR-0020, amended 2026-12-07). */
		fromElsewhere: boolean('from_elsewhere').notNull().default(false)
	},
	(t) => [
		index('paid_part_occurrence').on(t.itemId, t.originalDate),
		check('paid_part_amount_positive', sql`${t.amountMinor} > 0`)
	]
);

/** One occurrence skipped or changed, without changing its rule. */
export const occurrenceOverride = payday.table(
	'occurrence_override',
	{
		id: id(),
		itemId: integer('item_id').notNull(),
		originalDate: day('original_date').notNull(),
		/** skip | change */
		action: text('action').notNull(),
		newDate: day('new_date'),
		newAmountMinor: money('new_amount_minor'),
		createdAt: text('created_at').notNull().default(now)
	},
	(t) => [uniqueIndex('occurrence_override_item_date').on(t.itemId, t.originalDate)]
);

/**
 * One payday check-in. It exists from the moment it is started, with the step it has reached, so a
 * dropped connection resumes where it stopped; `finishedAt` is null until it is saved.
 */
export const checkIn = payday.table(
	'check_in',
	{
		id: id(),
		ownerId: integer('owner_id').notNull(),
		startedAt: text('started_at').notNull(),
		finishedAt: text('finished_at'),
		/** Whole seconds from start to finish. */
		durationSeconds: integer('duration_seconds'),
		/** pay | balance | spending | payments | loans | finish | done */
		currentStep: text('current_step').notNull().default('pay'),
		payLanded: boolean('pay_landed'),
		payAmountMinor: money('pay_amount_minor'),
		balanceMinor: money('balance_minor'),
		expectedMinor: money('expected_minor'),
		/** Expected minus actual. Can be negative: more arrived than was counted. */
		spentMinor: money('spent_minor'),
		/** What the owner had logged as spent since the last balance when this was saved; null if nothing. */
		loggedMinor: money('logged_minor'),
		/**
		 * What the owner had put into goals since the last balance when this was saved (ADR-0032): moved
		 * to savings, so not spending when logged is set beside spent. Null if nothing; null on every
		 * check-in saved before goals existed.
		 */
		savedMinor: money('saved_minor'),
		/**
		 * When the balance step was saved: the moment the bank figure was read (ADR-0012). Finishing
		 * stamps the account's balance with this, not with the time of finishing. Null before that step.
		 */
		balanceReadAt: text('balance_read_at'),
		/** The date the balance was true on: the owner's today when the check-in was started. */
		asOf: day('as_of').notNull()
	},
	(t) => [
		index('check_in_owner').on(t.ownerId),
		// One unfinished check-in per owner: a double tap on Start cannot open a second.
		uniqueIndex('check_in_one_open')
			.on(t.ownerId)
			.where(sql`finished_at IS NULL`)
	]
);

/** Whether one scheduled payment went out. The occurrence is named by the date its rule gave it. */
export const paymentConfirmation = payday.table(
	'payment_confirmation',
	{
		id: id(),
		checkInId: integer('check_in_id').notNull(),
		itemId: integer('item_id').notNull(),
		originalDate: day('original_date').notNull(),
		dueDate: day('due_date').notNull(),
		amountMinor: money('amount_minor').notNull(),
		/** paid | missed */
		status: text('status').notNull(),
		/**
		 * How much of it went out, set only on a Phase 14 part answer (stored as `missed`, so code from
		 * before reads it as not paid, which errs low). Null on every other answer.
		 */
		paidMinor: money('paid_minor'),
		/** Phase 14 answers carry what is unpaid into the next payment (ADR-0034); false on every older row. */
		carries: boolean('carries').notNull().default(false)
	},
	(t) => [
		check('payment_confirmation_paid_positive', sql`${t.paidMinor} is null or ${t.paidMinor} > 0`),
		uniqueIndex('payment_confirmation_occurrence').on(t.checkInId, t.itemId, t.originalDate),
		index('payment_confirmation_item').on(t.itemId, t.originalDate)
	]
);

/**
 * What a payday update paid toward an unpaid amount held on its own line (ADR-0034): one row per held
 * line settled in a check-in, `source_date` the original date of the payment the carry came out of.
 * 0 is "not paid". It never rewrites the answer it settles: the engine adds up the rows of finished
 * check-ins as that answer's `paidLater`. Rows go with their check-in or owner.
 */
export const carryPayment = payday.table(
	'carry_payment',
	{
		id: id(),
		ownerId: integer('owner_id')
			.notNull()
			.references(() => owner.id, { onDelete: 'cascade' }),
		checkInId: integer('check_in_id')
			.notNull()
			.references(() => checkIn.id, { onDelete: 'cascade' }),
		itemId: integer('item_id').notNull(),
		sourceDate: day('source_date').notNull(),
		amountMinor: money('amount_minor').notNull()
	},
	(t) => [
		// The owner's cascade has to find its rows without a scan.
		index('carry_payment_owner').on(t.ownerId),
		uniqueIndex('carry_payment_line').on(t.checkInId, t.itemId, t.sourceDate),
		index('carry_payment_source').on(t.itemId, t.sourceDate),
		check('carry_payment_amount_not_negative', sql`${t.amountMinor} >= 0`)
	]
);

/**
 * Something the owner owes: one table for all four kinds (credit card, instalment loan, buy-now-
 * pay-later plan, informal loan). Only the projection differs by type (`#lib/domain/loans.ts`).
 * Its payments are its schedule item, so the safe-to-spend number counts each payment once.
 */
export const loan = payday.table(
	'loan',
	{
		id: id(),
		ownerId: integer('owner_id').notNull(),
		/** credit-card | instalment | bnpl | informal */
		type: text('type').notNull(),
		name: text('name').notNull(),
		/** Who it is owed to. Optional. */
		lender: text('lender'),
		/** What is owed, as last entered or confirmed at a check-in. */
		balanceMinor: money('balance_minor').notNull(),
		/** The date `balanceMinor` was true on. */
		balanceAsOf: day('balance_as_of').notNull(),
		/** The yearly rate (APR) in basis points. NULL means unknown, never a guess; 0 is a known 0%. */
		rateBp: integer('rate_bp'),
		/** The schedule item that carries this loan's payments. The item is never copied or changed. */
		scheduleItemId: integer('schedule_item_id'),
		/** A card's minimum payment: max(floor, balance x pct), capped at the balance. */
		minPctBp: integer('min_pct_bp'),
		minFloorMinor: money('min_floor_minor'),
		createdAt: text('created_at').notNull().default(now),
		closedAt: text('closed_at')
	},
	(t) => [index('loan_owner').on(t.ownerId), index('loan_schedule_item').on(t.scheduleItemId)]
);

/** Every balance a loan has been given: when entered, and at each check-in that confirmed it. */
export const loanBalance = payday.table(
	'loan_balance',
	{
		id: id(),
		loanId: integer('loan_id').notNull(),
		/** Set when the balance was confirmed at a check-in. */
		checkInId: integer('check_in_id'),
		asOf: day('as_of').notNull(),
		balanceMinor: money('balance_minor').notNull(),
		/** entered | check-in */
		source: text('source').notNull(),
		/**
		 * When the loans step saved this balance: the moment the lender's figure was read. Null for
		 * balances entered by hand and for those saved before this column; they fall back to the
		 * account balance's read time.
		 */
		readAt: text('read_at')
	},
	(t) => [
		index('loan_balance_loan').on(t.loanId),
		index('loan_balance_check_in').on(t.checkInId),
		// A check-in confirms each loan once, so a double submit cannot count a debt twice.
		uniqueIndex('loan_balance_check_in_loan').on(t.checkInId, t.loanId)
	]
);

/**
 * Something the owner is saving toward (ADR-0032): a name, a target and, if they want one, a date.
 * What it has saved is its deposits less its withdrawals (`goal_entry`). Goes with the owner.
 */
export const goal = payday.table(
	'goal',
	{
		id: id(),
		ownerId: integer('owner_id')
			.notNull()
			.references(() => owner.id, { onDelete: 'cascade' }),
		/** At most 60 characters, trimmed. */
		name: text('name').notNull(),
		/** Always above zero. */
		targetMinor: money('target_minor').notNull(),
		/** The day the owner wants to reach it by; null for no date. */
		targetOn: day('target_on'),
		/** When the owner marked it reached; null while they are still saving. */
		reachedAt: text('reached_at'),
		createdAt: text('created_at').notNull().default(now),
		updatedAt: text('updated_at').notNull().default(now)
	},
	(t) => [
		index('goal_owner').on(t.ownerId),
		check('goal_target_positive', sql`${t.targetMinor} > 0`)
	]
);

/**
 * Money put into a goal or taken back out (ADR-0032). A deposit is money moved out of the account to
 * savings: it lowers the safe-to-spend number until a newer balance, by the rule a logged expense
 * follows (ADR-0012), so `on_day` and `logged_at` play the parts of `spent_on` and `logged_at`. A
 * withdrawal never touches the number: the money is back in the account, and the next balance shows
 * it. Goes with its goal and with the owner.
 */
export const goalEntry = payday.table(
	'goal_entry',
	{
		id: id(),
		ownerId: integer('owner_id')
			.notNull()
			.references(() => owner.id, { onDelete: 'cascade' }),
		goalId: integer('goal_id')
			.notNull()
			.references(() => goal.id, { onDelete: 'cascade' }),
		/** deposit | withdrawal */
		kind: text('kind').notNull(),
		/** Always above zero, whichever the kind. */
		amountMinor: money('amount_minor').notNull(),
		/** The day it happened, in the owner's time zone. */
		onDay: day('on_day').notNull(),
		/** When it was recorded: the counting rule compares it with the balance's read time. */
		loggedAt: text('logged_at').notNull()
	},
	(t) => [
		index('goal_entry_goal').on(t.goalId),
		index('goal_entry_owner_day').on(t.ownerId, t.onDay),
		check('goal_entry_amount_positive', sql`${t.amountMinor} > 0`),
		check('goal_entry_kind', sql`${t.kind} in ('deposit', 'withdrawal')`)
	]
);
