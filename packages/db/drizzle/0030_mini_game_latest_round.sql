-- 小游戏列表只看每个榜最近一轮抓到的名次（之前合并一天里几轮的最好名次，名次会重复、跳号）。
-- 已有的行先按原来的名次和最后修改时间补上，下一轮抓取后列表就是最近一轮的
ALTER TABLE "mini_game_ranks" ADD COLUMN "latest_rank" smallint;--> statement-breakpoint
ALTER TABLE "mini_game_ranks" ADD COLUMN "seen_at" timestamp with time zone;--> statement-breakpoint
UPDATE "mini_game_ranks" SET "latest_rank" = "rank", "seen_at" = "updated_at";--> statement-breakpoint
ALTER TABLE "mini_game_ranks" ALTER COLUMN "latest_rank" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mini_game_ranks" ALTER COLUMN "seen_at" SET NOT NULL;
