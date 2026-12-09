ALTER TYPE "public"."game_metric" ADD VALUE 'bilibili';--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "released_on" date;--> statement-breakpoint
-- 已收录游戏的发售日：Steam 英文原文 "Nov 10, 2026" 或 "10 Nov, 2026"，只有月份、季度的留空
UPDATE "games" SET "released_on" = to_date("release_date", 'Mon DD, YYYY') WHERE "release_date" ~ '^[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}$';--> statement-breakpoint
UPDATE "games" SET "released_on" = to_date("release_date", 'DD Mon, YYYY') WHERE "release_date" ~ '^[0-9]{1,2} [A-Z][a-z]{2}, [0-9]{4}$';
