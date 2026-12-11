-- Tenancy and membership guards (drizzle-kit generated, then ordered and made live-safe by hand: drizzle-kit has no NOT VALID).
-- 1. Indexes behind the membership and workspace lookups (each foreign key below leads an index, so a user, project or
--    workspace delete no longer scans these tables).
-- 2. A role column holds only a role the app knows (the TypeScript enum is not enforced by Postgres).
-- 3. A ticket's state belongs to the ticket's own project (composite foreign key ticket(state_id, project_id) ->
--    workflow_state(id, project_id)).
-- Live safety: the CHECKs and the foreign key are added NOT VALID, so adding them reads no existing row and new rows are
-- checked at once. VALIDATE then runs in its own subtransaction (DO block below): a production row that breaks a rule
-- leaves the constraint NOT VALID with a server-side warning (the drivers print no notices), instead of failing the deploy. The tables are small
-- (production on 2026-12-11: 6 users, 2 projects, 0 tickets, 0 violating rows), so the brief locks of the plain
-- CREATE INDEX / ADD UNIQUE statements are fine; a large table would need CREATE INDEX CONCURRENTLY outside a migration.
CREATE INDEX "workspace_owner_idx" ON "workspace" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "workspace_member_user_idx" ON "workspace_member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "project_workspace_idx" ON "project" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "project_owner_idx" ON "project" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "project_member_user_idx" ON "project_member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "invitation_project_idx" ON "invitation" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "github_pull_request_project_idx" ON "github_pull_request" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "vcs_webhook_delivery_project_idx" ON "vcs_webhook_delivery" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "ticket_state_idx" ON "ticket" USING btree ("state_id","project_id");--> statement-breakpoint
ALTER TABLE "workflow_state" ADD CONSTRAINT "workflow_state_id_project_uq" UNIQUE("id","project_id");--> statement-breakpoint
ALTER TABLE "workspace_member" ADD CONSTRAINT "workspace_member_role_check" CHECK ("workspace_member"."role" in ('owner', 'admin', 'member')) NOT VALID;--> statement-breakpoint
ALTER TABLE "workspace_invitation" ADD CONSTRAINT "workspace_invitation_role_check" CHECK ("workspace_invitation"."role" in ('admin', 'member')) NOT VALID;--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_role_check" CHECK ("project_member"."role" in ('owner', 'admin', 'member', 'guest')) NOT VALID;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_role_check" CHECK ("invitation"."role" in ('admin', 'member', 'guest')) NOT VALID;--> statement-breakpoint
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_state_same_project_fk" FOREIGN KEY ("state_id","project_id") REFERENCES "public"."workflow_state"("id","project_id") ON DELETE restrict ON UPDATE no action NOT VALID;--> statement-breakpoint
DO $$
DECLARE
    c record;
BEGIN
    FOR c IN SELECT * FROM (VALUES
        ('workspace_member', 'workspace_member_role_check'),
        ('workspace_invitation', 'workspace_invitation_role_check'),
        ('project_member', 'project_member_role_check'),
        ('invitation', 'invitation_role_check'),
        ('ticket', 'ticket_state_same_project_fk')) AS v (tbl, con)
    LOOP
        BEGIN
            EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', c.tbl, c.con);
        EXCEPTION WHEN check_violation OR foreign_key_violation THEN
            RAISE WARNING '% stays NOT VALID: existing rows break it (new rows are checked)', c.con;
        END;
    END LOOP;
END
$$;
