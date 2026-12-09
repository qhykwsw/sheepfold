CREATE TYPE "public"."game_image_source" AS ENUM('steam', 'taptap', 'rawg');--> statement-breakpoint
CREATE TABLE "game_cover_files" (
	"game_id" integer PRIMARY KEY NOT NULL,
	"content_type" text NOT NULL,
	"data" "bytea" NOT NULL,
	"source_url" text NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "image_source" "game_image_source";--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "cover_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_cover_files" ADD CONSTRAINT "game_cover_files_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- 已有的封面图都来自 Steam 商店
UPDATE "games" SET "image_source" = 'steam' WHERE "image_url" IS NOT NULL;--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "game_cover_files" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
