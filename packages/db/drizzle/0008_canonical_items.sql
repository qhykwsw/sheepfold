ALTER TABLE "items" ADD COLUMN "canonical_key" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "items_canonical_key" ON "items" USING btree ("canonical_key") WHERE "items"."canonical_key" is not null;