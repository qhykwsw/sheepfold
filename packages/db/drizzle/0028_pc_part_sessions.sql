CREATE TYPE "public"."pc_part_request_kind" AS ENUM('search', 'track');--> statement-breakpoint
CREATE TYPE "public"."pc_part_request_status" AS ENUM('pending', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "pc_part_requests" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pc_part_requests_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"platform" "pc_part_platform" NOT NULL,
	"kind" "pc_part_request_kind" NOT NULL,
	"query" text NOT NULL,
	"model_id" integer,
	"note" text,
	"status" "pc_part_request_status" DEFAULT 'pending' NOT NULL,
	"result" text,
	"agent_run_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "pc_part_platform_states" ADD COLUMN "session_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pc_part_platform_states" ADD COLUMN "session_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pc_part_requests" ADD CONSTRAINT "pc_part_requests_model_id_pc_part_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."pc_part_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_part_requests" ADD CONSTRAINT "pc_part_requests_agent_run_id_agent_runs_id_fk" FOREIGN KEY ("agent_run_id") REFERENCES "public"."agent_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pc_part_requests_status_idx" ON "pc_part_requests" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "pc_part_listings" DROP COLUMN "missing_since";--> statement-breakpoint
-- 每个型号在每个平台只跟一款商品：留最早收的那款，其余标为不跟，价格历史保留
UPDATE "pc_part_listings" AS l
SET "status" = 'removed', "removed_reason" = '改成每个型号只跟一款商品', "removed_at" = now()
WHERE l."status" = 'active'
  AND EXISTS (
    SELECT 1 FROM "pc_part_listings" AS k
    WHERE k."model_id" = l."model_id" AND k."platform" = l."platform"
      AND k."status" = 'active' AND k."id" < l."id"
  );
