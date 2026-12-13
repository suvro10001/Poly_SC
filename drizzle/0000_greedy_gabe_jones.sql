CREATE TABLE "app_sync_meta" (
	"id" text PRIMARY KEY DEFAULT 'singleton' NOT NULL,
	"version" bigint NOT NULL,
	"restore_epoch" bigint DEFAULT 0 NOT NULL,
	"items_version" bigint DEFAULT 0 NOT NULL,
	"items_cleared" boolean DEFAULT false NOT NULL,
	"sync_protocol_version" integer DEFAULT 2 NOT NULL,
	"active_effective_date" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_sync_slices" (
	"slice_key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"version" bigint NOT NULL,
	"sender_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "automated_backups" (
	"date_key" text PRIMARY KEY NOT NULL,
	"backup_type" text DEFAULT 'automated_daily' NOT NULL,
	"app_title" text NOT NULL,
	"record_count" integer DEFAULT 0 NOT NULL,
	"size_bytes" integer DEFAULT 0 NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comm_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"member_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_all_staff" boolean DEFAULT false NOT NULL,
	"created_by_id" text,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comm_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"temp_id" text,
	"channel_type" text DEFAULT 'group' NOT NULL,
	"sender_id" text NOT NULL,
	"sender_name" text NOT NULL,
	"sender_role" text,
	"sender_branch" text,
	"target_user_id" text,
	"group_id" text,
	"text" text NOT NULL,
	"kind" text DEFAULT 'text' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comm_notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"type" text DEFAULT 'system' NOT NULL,
	"branch_name" text,
	"actor_id" text,
	"actor_name" text,
	"target_user_id" text,
	"read_by" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "app_sync_slices_updated_at_idx" ON "app_sync_slices" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "automated_backups_created_at_idx" ON "automated_backups" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "comm_messages_created_at_idx" ON "comm_messages" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "comm_messages_group_id_idx" ON "comm_messages" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "comm_messages_temp_id_idx" ON "comm_messages" USING btree ("temp_id");--> statement-breakpoint
CREATE INDEX "comm_notifications_created_at_idx" ON "comm_notifications" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "comm_notifications_target_user_idx" ON "comm_notifications" USING btree ("target_user_id");