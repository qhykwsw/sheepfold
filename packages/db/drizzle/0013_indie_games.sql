CREATE TYPE "public"."game_metric" AS ENUM('players', 'followers');--> statement-breakpoint
CREATE TYPE "public"."game_status" AS ENUM('released', 'demo', 'upcoming', 'unlisted');--> statement-breakpoint
CREATE TABLE "game_mentions" (
	"game_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_mentions_game_id_item_id_pk" PRIMARY KEY("game_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "game_samples" (
	"game_id" integer NOT NULL,
	"metric" "game_metric" NOT NULL,
	"sampled_at" timestamp with time zone NOT NULL,
	"value" integer NOT NULL,
	CONSTRAINT "game_samples_game_id_metric_sampled_at_pk" PRIMARY KEY("game_id","metric","sampled_at")
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "games_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"steam_app_id" integer,
	"demo_app_ids" integer[] DEFAULT '{}'::int[] NOT NULL,
	"name" text NOT NULL,
	"name_zh" text,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"name_keys" text[] DEFAULT '{}'::text[] NOT NULL,
	"developers" text[] DEFAULT '{}'::text[] NOT NULL,
	"publishers" text[] DEFAULT '{}'::text[] NOT NULL,
	"genres" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "game_status" DEFAULT 'unlisted' NOT NULL,
	"release_date" text,
	"image_url" text,
	"description" text,
	"is_indie" boolean,
	"is_idle" boolean DEFAULT false NOT NULL,
	"judge_reason" text,
	"blurb" text,
	"blurb_at" timestamp with time zone,
	"steam_checked_at" timestamp with time zone,
	"last_seen_on_steam_at" timestamp with time zone,
	"listed" boolean DEFAULT false NOT NULL,
	"buzz" real DEFAULT 0 NOT NULL,
	"signals" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"evaluated_at" timestamp with time zone,
	"first_listed_at" timestamp with time zone,
	"last_listed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_mentions" ADD CONSTRAINT "game_mentions_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_mentions" ADD CONSTRAINT "game_mentions_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_samples" ADD CONSTRAINT "game_samples_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "game_mentions_item_idx" ON "game_mentions" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "games_steam_app_id_key" ON "games" USING btree ("steam_app_id");--> statement-breakpoint
CREATE INDEX "games_name_keys_idx" ON "games" USING gin ("name_keys");--> statement-breakpoint
CREATE INDEX "games_listed_idx" ON "games" USING btree ("listed","buzz" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "games_last_listed_idx" ON "games" USING btree ("last_listed_at" DESC NULLS LAST);