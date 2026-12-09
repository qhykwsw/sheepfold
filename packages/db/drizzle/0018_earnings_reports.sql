CREATE TABLE "earnings_reports" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "earnings_reports_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"company" text NOT NULL,
	"company_name" text NOT NULL,
	"period_end" date NOT NULL,
	"period_label" text NOT NULL,
	"disclosed_on" date NOT NULL,
	"currency" text,
	"revenue" double precision,
	"revenue_yoy" double precision,
	"net_income" double precision,
	"net_income_yoy" double precision,
	"net_income_previous" double precision,
	"game_revenue" double precision,
	"game_revenue_yoy" double precision,
	"game_revenue_label" text,
	"summary_zh" text DEFAULT '' NOT NULL,
	"key_points" text[] DEFAULT '{}'::text[] NOT NULL,
	"documents" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "earnings_reports_key" ON "earnings_reports" USING btree ("company","period_end");--> statement-breakpoint
CREATE INDEX "earnings_reports_disclosed_idx" ON "earnings_reports" USING btree ("disclosed_on");--> statement-breakpoint
-- 这张表要推到演示库，同步任务靠 updated_at 认出改过的行
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "earnings_reports" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
