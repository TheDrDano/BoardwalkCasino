CREATE TABLE "sweepstakes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"opens_at" timestamp with time zone NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"server_seed" text NOT NULL,
	"server_seed_hash" text NOT NULL,
	"client_seed" text NOT NULL,
	"nonce" integer DEFAULT 0 NOT NULL,
	"prize_pool" bigint NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"winners" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"entrant_count" integer DEFAULT 0 NOT NULL,
	"ticket_count" integer DEFAULT 0 NOT NULL,
	"drawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_cache_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "cache_streak" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "sweepstakes_state_idx" ON "sweepstakes" USING btree ("state","closes_at");--> statement-breakpoint
CREATE INDEX "sweepstakes_kind_idx" ON "sweepstakes" USING btree ("kind","closes_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "sweepstakes_one_open_per_kind" ON "sweepstakes" USING btree ("kind") WHERE "sweepstakes"."state" = 'open';