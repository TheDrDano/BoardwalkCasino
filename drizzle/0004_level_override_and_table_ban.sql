ALTER TABLE "users" ADD COLUMN "table_banned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "table_ban_reason" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "level_override" smallint;