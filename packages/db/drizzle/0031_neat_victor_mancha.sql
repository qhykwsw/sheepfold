ALTER TYPE "public"."agent_task_kind" ADD VALUE 'browse_pc_parts';--> statement-breakpoint
ALTER TYPE "public"."pc_part_platform_state" ADD VALUE 'paused';--> statement-breakpoint
ALTER TABLE "pc_part_listings" ADD COLUMN "followed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pc_part_platform_states" ADD COLUMN "blocked_at" timestamp with time zone;