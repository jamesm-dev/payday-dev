-- Phase 14: where an early payment was paid from (ADR-0020, amended 2026-12-07). Only adds a column
-- to each table, false on every existing row: every mark and part made before this reads as paid
-- from the account, as it always did, so no number moves (ADR-0015). The code that ran before
-- this never writes the column, and its default keeps that meaning.
ALTER TABLE "payday"."paid_mark" ADD COLUMN "from_elsewhere" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payday"."paid_part" ADD COLUMN "from_elsewhere" boolean DEFAULT false NOT NULL;