CREATE TABLE "llm_benchmarks" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "llm_benchmarks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"day" date NOT NULL,
	"model_id" text NOT NULL,
	"name" text NOT NULL,
	"creator" text,
	"intelligence_index" real,
	"coding_index" real,
	"math_index" real,
	"price_blended" real,
	"price_input" real,
	"price_output" real,
	"output_speed" real,
	"time_to_first_token" real,
	"evaluations" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "model_rankings_key";--> statement-breakpoint
DROP INDEX "model_rankings_latest_idx";--> statement-breakpoint
ALTER TABLE "model_rankings" ADD COLUMN "source" text DEFAULT 'lmarena' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "llm_benchmarks_key" ON "llm_benchmarks" USING btree ("day","model_id");--> statement-breakpoint
CREATE INDEX "llm_benchmarks_day_idx" ON "llm_benchmarks" USING btree ("day" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "model_rankings_key" ON "model_rankings" USING btree ("source","arena","publish_date","model_name");--> statement-breakpoint
CREATE INDEX "model_rankings_latest_idx" ON "model_rankings" USING btree ("source","arena","publish_date" DESC NULLS LAST,"rank");