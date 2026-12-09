CREATE TABLE "domains" (
	"slug" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"importance_criteria" text NOT NULL,
	"brief_limit" integer,
	"position" integer NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "domains" SET DATA TYPE text[] USING "domains"::text[];--> statement-breakpoint
ALTER TABLE "items" ALTER COLUMN "item_domains" SET DATA TYPE text[] USING "item_domains"::text[];--> statement-breakpoint
ALTER TABLE "sources" ALTER COLUMN "domains" SET DATA TYPE text[] USING "domains"::text[];--> statement-breakpoint
ALTER TABLE "topics" ALTER COLUMN "domains" SET DATA TYPE text[] USING "domains"::text[];--> statement-breakpoint
DROP TYPE "public"."domain";