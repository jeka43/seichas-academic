-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "projects" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "short" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'active',

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" SERIAL NOT NULL,
    "project_id" INTEGER,
    "title" TEXT NOT NULL,
    "raw_input" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "due_at" TIMESTAMP(3),
    "due_kind" TEXT,
    "earliest_start_at" TIMESTAMP(3),
    "estimate_min" INTEGER,
    "energy" TEXT,
    "context" TEXT NOT NULL DEFAULT 'any',
    "first_step" TEXT,
    "blocked_reason" TEXT,
    "reject_count" INTEGER NOT NULL DEFAULT 0,
    "snoozed_until" TIMESTAMP(3),
    "waiting_check_at" TIMESTAMP(3),
    "card_message_id" INTEGER,
    "recur" TEXT,
    "plan_date" TEXT,
    "plan_order" INTEGER,
    "recur_times" TEXT,
    "unit_title" TEXT,
    "parent_id" INTEGER,
    "instance_date" TEXT,
    "recur_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recommendations" (
    "id" SERIAL NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "shortlist" JSONB NOT NULL,
    "chosen_task_id" INTEGER,
    "first_step" TEXT,
    "why" TEXT,
    "confidence" DOUBLE PRECISION,
    "source" TEXT NOT NULL,
    "planner_version" TEXT NOT NULL,
    "message_id" INTEGER,
    "window_min" INTEGER,
    "card" JSONB,
    "trigger" TEXT,

    CONSTRAINT "recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" SERIAL NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "task_id" INTEGER,
    "recommendation_id" INTEGER,
    "type" TEXT NOT NULL,
    "reason" TEXT,
    "free_text" TEXT,
    "actual_min" INTEGER,
    "idempotency_key" TEXT,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "facts" (
    "id" SERIAL NOT NULL,
    "text" TEXT NOT NULL,
    "source" TEXT,
    "confidence" DOUBLE PRECISION,
    "valid_until" TIMESTAMP(3),
    "sensitive" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "facts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_events" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "start_at" TIMESTAMP(3) NOT NULL,
    "end_at" TIMESTAMP(3) NOT NULL,
    "title" TEXT NOT NULL,
    "busy" BOOLEAN NOT NULL DEFAULT true,
    "kind" TEXT NOT NULL DEFAULT 'event',
    "source" TEXT NOT NULL,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "projects_short_key" ON "projects"("short");

-- CreateIndex
CREATE INDEX "tasks_status_idx" ON "tasks"("status");

-- CreateIndex
CREATE INDEX "tasks_card_message_id_idx" ON "tasks"("card_message_id");

-- CreateIndex
CREATE INDEX "tasks_recur_key_idx" ON "tasks"("recur_key");

-- CreateIndex
CREATE INDEX "tasks_parent_id_idx" ON "tasks"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "events_idempotency_key_key" ON "events"("idempotency_key");

-- CreateIndex
CREATE INDEX "events_ts_idx" ON "events"("ts");

-- CreateIndex
CREATE INDEX "events_task_id_idx" ON "events"("task_id");

-- CreateIndex
CREATE INDEX "calendar_events_start_at_idx" ON "calendar_events"("start_at");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_events_source_uid_start_at_key" ON "calendar_events"("source", "uid", "start_at");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
