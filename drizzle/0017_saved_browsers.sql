-- Browsers that are kept for a player's next visit. The files are in a volume; this says whose
-- there are. Only adds things: nothing that exists changes.
CREATE TABLE "saved_browsers" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"keep" boolean DEFAULT true NOT NULL,
	"saved_at" timestamp with time zone,
	"bytes" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "saved_browsers" ADD CONSTRAINT "saved_browsers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "browser_sessions" ADD COLUMN "ready_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "browser_sessions" ADD COLUMN "settled_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX "browser_sessions_member_idx" ON "browser_sessions" USING btree ("pool_member","created_at" DESC);
