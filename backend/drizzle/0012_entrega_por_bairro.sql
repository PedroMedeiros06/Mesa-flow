CREATE TABLE "app"."delivery_areas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"state" text NOT NULL,
	"city" text NOT NULL,
	"city_key" text NOT NULL,
	"district" text NOT NULL,
	"district_key" text NOT NULL,
	"fee_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_areas_place" UNIQUE("company_id","state","city_key","district_key"),
	CONSTRAINT "delivery_areas_fee" CHECK ("app"."delivery_areas"."fee_cents" between 0 and 20000),
	CONSTRAINT "delivery_areas_state" CHECK ("app"."delivery_areas"."state" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
ALTER TABLE "app"."delivery_areas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."companies" ADD COLUMN "delivery_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."delivery_areas" ADD CONSTRAINT "delivery_areas_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE cascade ON UPDATE no action;