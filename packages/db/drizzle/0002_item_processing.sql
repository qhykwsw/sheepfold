CREATE TYPE "public"."body_source" AS ENUM('feed', 'extracted', 'none');--> statement-breakpoint
CREATE TYPE "public"."item_stage" AS ENUM('extract', 'enrich', 'embed', 'done', 'skipped', 'failed');--> statement-breakpoint
CREATE TYPE "public"."llm_call_status" AS ENUM('succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "llm_calls_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"purpose" text NOT NULL,
	"model" text NOT NULL,
	"item_id" integer,
	"status" "llm_call_status" NOT NULL,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"duration_ms" integer NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "stage" "item_stage" DEFAULT 'extract' NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "stage_attempts" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "stage_error" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "failed_stage" "item_stage";--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "queued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "processed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "body" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "body_source" "body_source";--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "title_zh" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "summary_zh" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "key_points" jsonb;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "body_zh" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "item_domains" "domain"[];--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "importance" smallint;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "importance_reason" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "embedding" vector(1024);--> statement-breakpoint
ALTER TABLE "llm_calls" ADD CONSTRAINT "llm_calls_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "llm_calls_created_idx" ON "llm_calls" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "items_stage_idx" ON "items" USING btree ("stage","queued_at") WHERE "items"."stage" in ('extract', 'enrich', 'embed');--> statement-breakpoint
CREATE INDEX "items_feed_idx" ON "items" USING btree (coalesce("published_at", "discovered_at") desc,"id" DESC NULLS LAST) WHERE "items"."stage" = 'done';--> statement-breakpoint
CREATE INDEX "items_embedding_idx" ON "items" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
-- 历史存档不进入处理流程（与 @sheepfold/domain 的 initialStage 规则一致）
UPDATE "items" SET "stage" = 'skipped' WHERE coalesce("published_at", "discovered_at") < "discovered_at" - interval '7 days';
