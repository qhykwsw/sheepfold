CREATE TYPE "public"."calendar_kind" AS ENUM('license_batch', 'earnings');--> statement-breakpoint
CREATE TABLE "calendar_entries" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "calendar_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kind" "calendar_kind" NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"date" date NOT NULL,
	"title" text NOT NULL,
	"subject" text NOT NULL,
	"url" text,
	"detail" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "giveaways" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "giveaways_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"title" text NOT NULL,
	"platforms" text NOT NULL,
	"worth" text,
	"image_url" text,
	"url" text NOT NULL,
	"description" text,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "model_rankings" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "model_rankings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"arena" text NOT NULL,
	"publish_date" date NOT NULL,
	"rank" integer NOT NULL,
	"model_name" text NOT NULL,
	"organization" text,
	"license" text,
	"rating" real NOT NULL,
	"rating_lower" real,
	"rating_upper" real,
	"votes" integer,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_entries_key" ON "calendar_entries" USING btree ("kind","external_id");--> statement-breakpoint
CREATE INDEX "calendar_entries_date_idx" ON "calendar_entries" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "giveaways_key" ON "giveaways" USING btree ("source","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "model_rankings_key" ON "model_rankings" USING btree ("arena","publish_date","model_name");--> statement-breakpoint
CREATE INDEX "model_rankings_latest_idx" ON "model_rankings" USING btree ("arena","publish_date" DESC NULLS LAST,"rank");