-- 配件行情只采京东：先删掉天猫的商品、价格和平台状态，再把平台枚举里的 tmall 去掉
DELETE FROM "pc_part_prices" WHERE "listing_id" IN (SELECT "id" FROM "pc_part_listings" WHERE "platform" = 'tmall');--> statement-breakpoint
DELETE FROM "pc_part_listings" WHERE "platform" = 'tmall';--> statement-breakpoint
DELETE FROM "pc_part_platform_states" WHERE "platform" = 'tmall';--> statement-breakpoint
ALTER TABLE "pc_part_listings" ALTER COLUMN "platform" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "pc_part_platform_states" ALTER COLUMN "platform" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."pc_part_platform";--> statement-breakpoint
CREATE TYPE "public"."pc_part_platform" AS ENUM('jd');--> statement-breakpoint
ALTER TABLE "pc_part_listings" ALTER COLUMN "platform" SET DATA TYPE "public"."pc_part_platform" USING "platform"::"public"."pc_part_platform";--> statement-breakpoint
ALTER TABLE "pc_part_platform_states" ALTER COLUMN "platform" SET DATA TYPE "public"."pc_part_platform" USING "platform"::"public"."pc_part_platform";--> statement-breakpoint
DROP INDEX "pc_part_listings_item_key";--> statement-breakpoint
CREATE UNIQUE INDEX "pc_part_listings_item_key" ON "pc_part_listings" USING btree ("platform","item_id");--> statement-breakpoint
ALTER TABLE "pc_part_listings" DROP COLUMN "sku_id";