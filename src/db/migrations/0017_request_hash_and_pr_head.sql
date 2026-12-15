ALTER TABLE "github_pull_request" ADD COLUMN "head_sha" text;--> statement-breakpoint
ALTER TABLE "ticket" ADD COLUMN "create_request_hash" text;