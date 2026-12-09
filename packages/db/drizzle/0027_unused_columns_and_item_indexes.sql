DROP INDEX "items_event_idx";--> statement-breakpoint
CREATE INDEX "items_report_in_event_idx" ON "items" USING btree ("report_at") WHERE "items"."event_id" is not null;--> statement-breakpoint
CREATE INDEX "items_event_idx" ON "items" USING btree ("event_id","report_at");--> statement-breakpoint
ALTER TABLE "game_cover_files" DROP COLUMN "source_url";--> statement-breakpoint
ALTER TABLE "game_cover_files" DROP COLUMN "fetched_at";--> statement-breakpoint
ALTER TABLE "llm_benchmarks" DROP COLUMN "evaluations";--> statement-breakpoint
ALTER TABLE "mini_games" DROP COLUMN "description";--> statement-breakpoint
ALTER TABLE "oss_projects" DROP COLUMN "forks";--> statement-breakpoint
ALTER TABLE "pc_part_prices" DROP COLUMN "captured_at";