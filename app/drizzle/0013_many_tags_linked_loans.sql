-- Phase 15, after the owner's review on 2026-12-07 (ADR-0031 amendment, ADR-0036):
--
-- 1. A bill or expense carries any number of tags, not one: two join tables replace the single
--    `tag_id` that 0012 added. Each existing tag moves across, then every bill, loan payment and
--    expense with none gets the person's "General" tag, as a new one does from the app. Pay never
--    carries a tag. A tag or an item that goes takes its links with it (`cascade`).
-- 2. A bill an open loan is linked to becomes a loan payment, as linking one now makes it. Its
--    amount, dates, group and tags stay; set-asides hold for loan payments as for bills
--    (ADR-0009 amendment), so no number moves.
--
-- 0012 never reached Supabase before this, so dropping its two columns loses nothing there. The last
-- block takes Supabase's default grants off the two new tables, as 0008 to 0012 did (ADR-0014).
CREATE TABLE "payday"."expense_tag" (
	"expense_id" integer NOT NULL,
	"tag_id" integer NOT NULL,
	CONSTRAINT "expense_tag_expense_id_tag_id_pk" PRIMARY KEY("expense_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "payday"."item_tag" (
	"item_id" integer NOT NULL,
	"tag_id" integer NOT NULL,
	CONSTRAINT "item_tag_item_id_tag_id_pk" PRIMARY KEY("item_id","tag_id")
);
--> statement-breakpoint
ALTER TABLE "payday"."expense_tag" ADD CONSTRAINT "expense_tag_expense_id_expense_id_fk" FOREIGN KEY ("expense_id") REFERENCES "payday"."expense"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payday"."expense_tag" ADD CONSTRAINT "expense_tag_tag_id_tag_id_fk" FOREIGN KEY ("tag_id") REFERENCES "payday"."tag"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payday"."item_tag" ADD CONSTRAINT "item_tag_item_id_schedule_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "payday"."schedule_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payday"."item_tag" ADD CONSTRAINT "item_tag_tag_id_tag_id_fk" FOREIGN KEY ("tag_id") REFERENCES "payday"."tag"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_tag_tag" ON "payday"."expense_tag" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "item_tag_tag" ON "payday"."item_tag" USING btree ("tag_id");--> statement-breakpoint
INSERT INTO "payday"."item_tag" ("item_id", "tag_id")
SELECT "id", "tag_id" FROM "payday"."schedule_item" WHERE "tag_id" IS NOT NULL AND "kind" <> 'income';--> statement-breakpoint
INSERT INTO "payday"."expense_tag" ("expense_id", "tag_id")
SELECT "id", "tag_id" FROM "payday"."expense" WHERE "tag_id" IS NOT NULL;--> statement-breakpoint
UPDATE "payday"."schedule_item" SET "kind" = 'loan-payment'
WHERE "kind" = 'bill'
	AND "id" IN (SELECT "schedule_item_id" FROM "payday"."loan" WHERE "schedule_item_id" IS NOT NULL AND "closed_at" IS NULL);--> statement-breakpoint
INSERT INTO "payday"."item_tag" ("item_id", "tag_id")
SELECT i."id", t."id"
FROM "payday"."schedule_item" i
JOIN "payday"."account" a ON a."id" = i."account_id"
JOIN "payday"."tag" t ON t."owner_id" = a."owner_id" AND lower(t."name") = 'general'
WHERE i."kind" <> 'income'
	AND NOT EXISTS (SELECT 1 FROM "payday"."item_tag" x WHERE x."item_id" = i."id");--> statement-breakpoint
INSERT INTO "payday"."expense_tag" ("expense_id", "tag_id")
SELECT e."id", t."id"
FROM "payday"."expense" e
JOIN "payday"."tag" t ON t."owner_id" = e."owner_id" AND lower(t."name") = 'general'
WHERE NOT EXISTS (SELECT 1 FROM "payday"."expense_tag" x WHERE x."expense_id" = e."id");--> statement-breakpoint
ALTER TABLE "payday"."expense" DROP CONSTRAINT "expense_tag_id_tag_id_fk";--> statement-breakpoint
ALTER TABLE "payday"."schedule_item" DROP CONSTRAINT "schedule_item_tag_id_tag_id_fk";--> statement-breakpoint
ALTER TABLE "payday"."expense" DROP COLUMN "tag_id";--> statement-breakpoint
ALTER TABLE "payday"."schedule_item" DROP COLUMN "tag_id";--> statement-breakpoint
DO $$
DECLARE
	role_name text;
BEGIN
	FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
		IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
			EXECUTE format('REVOKE ALL ON TABLE payday.item_tag, payday.expense_tag FROM %I', role_name);
		END IF;
	END LOOP;
END
$$;
