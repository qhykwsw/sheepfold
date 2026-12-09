CREATE TABLE "mobile_game_ranks" (
	"day" date NOT NULL,
	"app_id" text NOT NULL,
	"rank" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_game_ranks_day_app_id_pk" PRIMARY KEY("day","app_id")
);
--> statement-breakpoint
CREATE TABLE "mobile_game_revenue" (
	"day" date NOT NULL,
	"app_id" text NOT NULL,
	"revenue" double precision NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_game_revenue_day_app_id_pk" PRIMARY KEY("day","app_id")
);
--> statement-breakpoint
CREATE TABLE "mobile_games" (
	"app_id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"publisher" text,
	"icon_url" text,
	"url" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oss_projects" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "oss_projects_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"github_id" text NOT NULL,
	"full_name" text NOT NULL,
	"description" text,
	"description_zh" text,
	"homepage" text,
	"language" text,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"category" text,
	"stars" integer NOT NULL,
	"stars_week_ago" integer,
	"forks" integer DEFAULT 0 NOT NULL,
	"repo_created_at" timestamp with time zone NOT NULL,
	"pushed_at" timestamp with time zone,
	"archived" boolean DEFAULT false NOT NULL,
	"classified_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stats_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oss_star_snapshots" (
	"project_id" integer NOT NULL,
	"day" date NOT NULL,
	"stars" integer NOT NULL,
	CONSTRAINT "oss_star_snapshots_project_id_day_pk" PRIMARY KEY("project_id","day")
);
--> statement-breakpoint
ALTER TABLE "daily_briefs" ADD COLUMN "covers_until" timestamp with time zone;--> statement-breakpoint
-- 已有的简报都是第二天早上出的终版，覆盖到第二天 0 点（北京时间）
UPDATE "daily_briefs" SET "covers_until" = ("day" + 1)::timestamp AT TIME ZONE 'Asia/Shanghai';--> statement-breakpoint
ALTER TABLE "daily_briefs" ALTER COLUMN "covers_until" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_briefs" ADD COLUMN "final" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "mobile_game_ranks" ADD CONSTRAINT "mobile_game_ranks_app_id_mobile_games_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."mobile_games"("app_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_game_revenue" ADD CONSTRAINT "mobile_game_revenue_app_id_mobile_games_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."mobile_games"("app_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oss_star_snapshots" ADD CONSTRAINT "oss_star_snapshots_project_id_oss_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."oss_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mobile_game_ranks_app_idx" ON "mobile_game_ranks" USING btree ("app_id");--> statement-breakpoint
CREATE INDEX "mobile_game_revenue_app_idx" ON "mobile_game_revenue" USING btree ("app_id");--> statement-breakpoint
CREATE UNIQUE INDEX "oss_projects_github_id" ON "oss_projects" USING btree ("github_id");--> statement-breakpoint
CREATE INDEX "oss_projects_category_idx" ON "oss_projects" USING btree ("category");--> statement-breakpoint
-- 这几张表要推到演示库，同步任务靠 updated_at 认出改过的行
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "oss_projects" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "mobile_games" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "mobile_game_ranks" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "mobile_game_revenue" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
