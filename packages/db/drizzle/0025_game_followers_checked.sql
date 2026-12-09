ALTER TABLE "games" ADD COLUMN "followers_checked_at" timestamp with time zone;--> statement-breakpoint
-- 以最近一次关注数采样的时间为起点：今天已经采过的今天不再重采
UPDATE "games" SET "followers_checked_at" = s.sampled_at
FROM (
  SELECT "game_id", max("sampled_at") AS sampled_at FROM "game_samples"
  WHERE "metric" = 'followers' GROUP BY "game_id"
) s
WHERE s.game_id = "games"."id";
