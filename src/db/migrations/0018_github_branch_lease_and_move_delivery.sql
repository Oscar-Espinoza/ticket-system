ALTER TABLE "github_pull_request" ADD COLUMN "move_delivery_id" text;--> statement-breakpoint
ALTER TABLE "ticket" ADD COLUMN "github_branch_lease_until" timestamp;