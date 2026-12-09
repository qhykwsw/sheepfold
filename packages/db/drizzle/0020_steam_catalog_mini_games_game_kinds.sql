CREATE TYPE "public"."game_kind" AS ENUM('indie', 'major', 'other');--> statement-breakpoint
CREATE TABLE "mini_game_listings" (
	"platform" text NOT NULL,
	"platform_id" text NOT NULL,
	"game_id" integer NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"developer" text,
	"released_on" date,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mini_game_listings_platform_platform_id_pk" PRIMARY KEY("platform","platform_id")
);
--> statement-breakpoint
CREATE TABLE "mini_game_ranks" (
	"day" date NOT NULL,
	"chart" text NOT NULL,
	"platform" text NOT NULL,
	"platform_id" text NOT NULL,
	"rank" smallint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mini_game_ranks_day_chart_platform_platform_id_pk" PRIMARY KEY("day","chart","platform","platform_id")
);
--> statement-breakpoint
CREATE TABLE "mini_game_samples" (
	"day" date NOT NULL,
	"platform" text NOT NULL,
	"platform_id" text NOT NULL,
	"followers" integer,
	"reviews" integer,
	"reservations" integer,
	"rating" real,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mini_game_samples_day_platform_platform_id_pk" PRIMARY KEY("day","platform","platform_id")
);
--> statement-breakpoint
CREATE TABLE "mini_games" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "mini_games_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"developer" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"icon_url" text,
	"description" text,
	"ai_made" boolean DEFAULT false NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "steam_app_events" (
	"app_id" integer NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"detail" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "steam_app_events_app_id_day_kind_pk" PRIMARY KEY("app_id","day","kind")
);
--> statement-breakpoint
CREATE TABLE "steam_app_history" (
	"app_id" integer NOT NULL,
	"day" date NOT NULL,
	"review_count" integer NOT NULL,
	"review_positive" smallint,
	"price_cny" integer,
	"discount_pct" smallint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "steam_app_history_app_id_day_pk" PRIMARY KEY("app_id","day")
);
--> statement-breakpoint
CREATE TABLE "steam_apps" (
	"app_id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_en" text,
	"name_keys" text[] DEFAULT '{}'::text[] NOT NULL,
	"developers" text[] DEFAULT '{}'::text[] NOT NULL,
	"publishers" text[] DEFAULT '{}'::text[] NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"released_on" date,
	"release_text" text,
	"coming_soon" boolean DEFAULT false NOT NULL,
	"early_access" boolean DEFAULT false NOT NULL,
	"review_count" integer DEFAULT 0 NOT NULL,
	"review_positive" smallint,
	"platforms" text[] DEFAULT '{}'::text[] NOT NULL,
	"price_cny" integer,
	"price_usd" integer,
	"discount_pct" smallint DEFAULT 0 NOT NULL,
	"cn_available" boolean DEFAULT true NOT NULL,
	"demo_app_ids" integer[] DEFAULT '{}'::int[] NOT NULL,
	"first_seen_on" date NOT NULL,
	"removed_on" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "earnings_reports" ADD COLUMN "segment_revenue" double precision;--> statement-breakpoint
ALTER TABLE "earnings_reports" ADD COLUMN "segment_revenue_yoy" double precision;--> statement-breakpoint
ALTER TABLE "earnings_reports" ADD COLUMN "segment_label" text;--> statement-breakpoint
ALTER TABLE "game_mentions" ADD COLUMN "main" boolean;--> statement-breakpoint
ALTER TABLE "game_mentions" ADD COLUMN "counted" boolean;--> statement-breakpoint
ALTER TABLE "game_mentions" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "kind" "game_kind";--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "major_studio" text;--> statement-breakpoint
ALTER TABLE "mini_game_listings" ADD CONSTRAINT "mini_game_listings_game_id_mini_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."mini_games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mini_game_listings_game_idx" ON "mini_game_listings" USING btree ("game_id");--> statement-breakpoint
CREATE INDEX "mini_game_ranks_listing_idx" ON "mini_game_ranks" USING btree ("platform","platform_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "mini_games_name_key" ON "mini_games" USING btree ("name_key");--> statement-breakpoint
CREATE INDEX "steam_app_events_day_idx" ON "steam_app_events" USING btree ("day");--> statement-breakpoint
CREATE INDEX "steam_app_history_day_idx" ON "steam_app_history" USING btree ("day");--> statement-breakpoint
CREATE INDEX "steam_apps_name_keys_idx" ON "steam_apps" USING gin ("name_keys");--> statement-breakpoint
CREATE INDEX "steam_apps_released_idx" ON "steam_apps" USING btree ("released_on");--> statement-breakpoint
UPDATE "games" SET "kind" = 'indie' WHERE "is_indie" IS TRUE;--> statement-breakpoint
UPDATE "earnings_reports" SET "segment_revenue" = "game_revenue", "segment_revenue_yoy" = "game_revenue_yoy", "segment_label" = "game_revenue_label";--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "steam_apps" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "steam_app_history" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "steam_app_events" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "mini_games" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "mini_game_listings" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "mini_game_ranks" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "mini_game_samples" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
