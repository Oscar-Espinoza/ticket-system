ALTER TABLE "comment" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', coalesce("body", ''))) STORED;--> statement-breakpoint
ALTER TABLE "ticket" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', coalesce("title", '') || ' ' || coalesce("description", ''))) STORED;--> statement-breakpoint
CREATE INDEX "comment_search_vector_idx" ON "comment" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "ticket_search_vector_idx" ON "ticket" USING gin ("search_vector");--> statement-breakpoint
DROP INDEX IF EXISTS "comment_search_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "ticket_search_idx";
