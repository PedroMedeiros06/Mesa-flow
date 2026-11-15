ALTER TABLE "app"."companies" ADD COLUMN "trial_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."companies" ADD COLUMN "trial_plan_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."companies" ADD CONSTRAINT "companies_trial_plan_id_plans_id_fk" FOREIGN KEY ("trial_plan_id") REFERENCES "app"."plans"("id") ON DELETE set null ON UPDATE no action;