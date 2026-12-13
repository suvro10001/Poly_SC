import {
  pgTable,
  text,
  bigint,
  boolean,
  integer,
  jsonb,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

export const appSyncMeta = pgTable("app_sync_meta", {
  id: text("id").primaryKey().default("singleton"),
  version: bigint("version", { mode: "number" }).notNull(),
  restoreEpoch: bigint("restore_epoch", { mode: "number" }).notNull().default(0),
  itemsVersion: bigint("items_version", { mode: "number" }).notNull().default(0),
  itemsCleared: boolean("items_cleared").notNull().default(false),
  syncProtocolVersion: integer("sync_protocol_version").notNull().default(2),
  activeEffectiveDate: text("active_effective_date"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const appSyncSlices = pgTable(
  "app_sync_slices",
  {
    sliceKey: text("slice_key").primaryKey(),
    value: jsonb("value").$type<unknown>().notNull(),
    version: bigint("version", { mode: "number" }).notNull(),
    senderId: text("sender_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("app_sync_slices_updated_at_idx").on(table.updatedAt)]
);

export const automatedBackups = pgTable(
  "automated_backups",
  {
    dateKey: text("date_key").primaryKey(),
    backupType: text("backup_type").notNull().default("automated_daily"),
    appTitle: text("app_title").notNull(),
    recordCount: integer("record_count").notNull().default(0),
    sizeBytes: integer("size_bytes").notNull().default(0),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("automated_backups_created_at_idx").on(table.createdAt)]
);

export const commNotifications = pgTable(
  "comm_notifications",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    type: text("type").notNull().default("system"),
    branchName: text("branch_name"),
    actorId: text("actor_id"),
    actorName: text("actor_name"),
    targetUserId: text("target_user_id"),
    readBy: jsonb("read_by").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("comm_notifications_created_at_idx").on(table.createdAt),
    index("comm_notifications_target_user_idx").on(table.targetUserId),
  ]
);

export const commGroups = pgTable("comm_groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  memberIds: jsonb("member_ids").$type<string[]>().notNull().default([]),
  isAllStaff: boolean("is_all_staff").notNull().default(false),
  createdById: text("created_by_id"),
  createdByName: text("created_by_name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const commMessages = pgTable(
  "comm_messages",
  {
    id: text("id").primaryKey(),
    tempId: text("temp_id"),
    channelType: text("channel_type").notNull().default("group"),
    senderId: text("sender_id").notNull(),
    senderName: text("sender_name").notNull(),
    senderRole: text("sender_role"),
    senderBranch: text("sender_branch"),
    targetUserId: text("target_user_id"),
    groupId: text("group_id"),
    text: text("text").notNull(),
    kind: text("kind").notNull().default("text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("comm_messages_created_at_idx").on(table.createdAt),
    index("comm_messages_group_id_idx").on(table.groupId),
    index("comm_messages_temp_id_idx").on(table.tempId),
  ]
);
