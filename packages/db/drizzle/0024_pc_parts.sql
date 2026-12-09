CREATE TYPE "public"."pc_part_category" AS ENUM('cpu', 'gpu', 'memory', 'ssd', 'hdd');--> statement-breakpoint
CREATE TYPE "public"."pc_part_listing_status" AS ENUM('active', 'removed');--> statement-breakpoint
CREATE TYPE "public"."pc_part_model_status" AS ENUM('active', 'retired');--> statement-breakpoint
CREATE TYPE "public"."pc_part_platform" AS ENUM('jd', 'tmall');--> statement-breakpoint
CREATE TYPE "public"."pc_part_platform_state" AS ENUM('ok', 'login_required', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."pc_part_tier" AS ENUM('entry', 'mainstream', 'high_end');--> statement-breakpoint
ALTER TYPE "public"."agent_task_kind" ADD VALUE 'maintain_pc_parts';--> statement-breakpoint
CREATE TABLE "pc_part_listings" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pc_part_listings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"model_id" integer NOT NULL,
	"platform" "pc_part_platform" NOT NULL,
	"item_id" text NOT NULL,
	"sku_id" text DEFAULT '' NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"shop" text NOT NULL,
	"status" "pc_part_listing_status" DEFAULT 'active' NOT NULL,
	"removed_reason" text,
	"removed_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"missing_since" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pc_part_models" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pc_part_models_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"category" "pc_part_category" NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"tier" "pc_part_tier" NOT NULL,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"released_on" date,
	"status" "pc_part_model_status" DEFAULT 'active' NOT NULL,
	"retired_at" timestamp with time zone,
	"hidden" boolean DEFAULT false NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pc_part_platform_states" (
	"platform" "pc_part_platform" PRIMARY KEY NOT NULL,
	"state" "pc_part_platform_state" DEFAULT 'ok' NOT NULL,
	"message" text,
	"since" timestamp with time zone DEFAULT now() NOT NULL,
	"attempted_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"pages_day" date,
	"pages" integer DEFAULT 0 NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pc_part_prices" (
	"listing_id" integer NOT NULL,
	"day" date NOT NULL,
	"price" double precision NOT NULL,
	"final_price" double precision NOT NULL,
	"in_stock" boolean NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pc_part_prices_listing_id_day_pk" PRIMARY KEY("listing_id","day")
);
--> statement-breakpoint
ALTER TABLE "pc_part_listings" ADD CONSTRAINT "pc_part_listings_model_id_pc_part_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."pc_part_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_part_prices" ADD CONSTRAINT "pc_part_prices_listing_id_pc_part_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."pc_part_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pc_part_listings_item_key" ON "pc_part_listings" USING btree ("platform","item_id","sku_id");--> statement-breakpoint
CREATE INDEX "pc_part_listings_model_idx" ON "pc_part_listings" USING btree ("model_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pc_part_models_name_key" ON "pc_part_models" USING btree ("name_key");--> statement-breakpoint
CREATE INDEX "pc_part_prices_day_idx" ON "pc_part_prices" USING btree ("day");--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "pc_part_models" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "pc_part_listings" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "pc_part_prices" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "pc_part_platform_states" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
