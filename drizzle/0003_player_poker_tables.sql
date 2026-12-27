ALTER TABLE "poker_tables" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "poker_tables" ADD COLUMN "ephemeral" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "poker_tables" ADD COLUMN "last_active_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "poker_tables" ADD CONSTRAINT "poker_tables_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;