-- Add optimistic concurrency without changing legacy status or definitions.
BEGIN;
ALTER TABLE "WorkflowVersion" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkflowVersion" ADD CONSTRAINT "WorkflowVersion_revision_nonnegative" CHECK ("revision" >= 0);
-- Deliberately SQL-managed partial unique index: published history is unrestricted.
CREATE UNIQUE INDEX "WorkflowVersion_one_draft_per_workflow" ON "WorkflowVersion" ("workflowId") WHERE "status" = 'DRAFT';
COMMIT;
