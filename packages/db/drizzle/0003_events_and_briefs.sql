CREATE TABLE "daily_briefs" (
	"day" date PRIMARY KEY NOT NULL,
	"intro" text NOT NULL,
	"entries" jsonb NOT NULL,
	"model" text NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"title_zh" text NOT NULL,
	"summary_zh" text,
	"domains" "domain"[] NOT NULL,
	"importance" smallint NOT NULL,
	"best_tier" "source_tier" NOT NULL,
	"first_report_item_id" integer,
	"first_reported_at" timestamp with time zone NOT NULL,
	"official_item_id" integer,
	"official_at" timestamp with time zone,
	"item_count" integer NOT NULL,
	"source_count" integer NOT NULL,
	"last_item_at" timestamp with time zone NOT NULL,
	"buzz" real DEFAULT 0 NOT NULL,
	"buzz_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "event_id" integer;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "report_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "is_official" boolean;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "clustered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_first_report_item_id_items_id_fk" FOREIGN KEY ("first_report_item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_official_item_id_items_id_fk" FOREIGN KEY ("official_item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_last_item_idx" ON "events" USING btree ("last_item_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "events_first_reported_idx" ON "events" USING btree ("first_reported_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "items_event_idx" ON "items" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "items_cluster_idx" ON "items" USING btree ("queued_at") WHERE "items"."stage" = 'done' and "items"."clustered_at" is null;