CREATE TABLE "app"."product_choice_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"min" integer NOT NULL,
	"max" integer NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_choice_groups_product_id" UNIQUE("company_id","product_id","id"),
	CONSTRAINT "product_choice_groups_range" CHECK ("app"."product_choice_groups"."min" >= 0 and "app"."product_choice_groups"."max" between 1 and 20 and "app"."product_choice_groups"."min" <= "app"."product_choice_groups"."max")
);
--> statement-breakpoint
ALTER TABLE "app"."product_choice_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."product_addons" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."product_addons" ADD COLUMN "ingredient_id" uuid;--> statement-breakpoint
ALTER TABLE "app"."product_addons" ADD COLUMN "quantity_milli" integer;--> statement-breakpoint
ALTER TABLE "app"."product_choice_groups" ADD CONSTRAINT "product_choice_groups_product_fk" FOREIGN KEY ("company_id","product_id") REFERENCES "app"."products"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_addons" ADD CONSTRAINT "product_addons_group_fk" FOREIGN KEY ("company_id","product_id","group_id") REFERENCES "app"."product_choice_groups"("company_id","product_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."product_addons" ADD CONSTRAINT "product_addons_ingredient_fk" FOREIGN KEY ("company_id","ingredient_id") REFERENCES "app"."ingredients"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_addons_ingredient" ON "app"."product_addons" USING btree ("ingredient_id");--> statement-breakpoint
ALTER TABLE "app"."product_addons" ADD CONSTRAINT "product_addons_consumption" CHECK (("app"."product_addons"."ingredient_id" is null) = ("app"."product_addons"."quantity_milli" is null) and ("app"."product_addons"."quantity_milli" is null or "app"."product_addons"."quantity_milli" > 0));