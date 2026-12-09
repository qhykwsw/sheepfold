CREATE TABLE "competitions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "competitions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"organizer" text,
	"platform" text,
	"url" text NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"summary_zh" text,
	"prize" text,
	"prize_usd" real,
	"starts_at" timestamp with time zone,
	"registration_deadline" timestamp with time zone,
	"submission_deadline" timestamp with time zone,
	"closes_at" timestamp with time zone,
	"restrictions" text,
	"needs_review" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "competitions_key" ON "competitions" USING btree ("source","external_id");--> statement-breakpoint
CREATE INDEX "competitions_closes_idx" ON "competitions" USING btree ("closes_at");--> statement-breakpoint
-- 这张表要推到演示库，同步任务靠 updated_at 认出改过的行
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "competitions" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
