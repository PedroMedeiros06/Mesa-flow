CREATE TABLE "app"."product_sizes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_cents" integer NOT NULL,
	"promo_price_cents" integer,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_sizes_price" CHECK ("app"."product_sizes"."price_cents" between 0 and 10000000 and ("app"."product_sizes"."promo_price_cents" is null or "app"."product_sizes"."promo_price_cents" between 0 and "app"."product_sizes"."price_cents" - 1))
);
--> statement-breakpoint
ALTER TABLE "app"."product_sizes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."product_addons" ADD COLUMN "size_values" jsonb;--> statement-breakpoint
ALTER TABLE "app"."product_ingredients" ADD COLUMN "size_quantities" jsonb;--> statement-breakpoint
ALTER TABLE "app"."product_sizes" ADD CONSTRAINT "product_sizes_product_fk" FOREIGN KEY ("company_id","product_id") REFERENCES "app"."products"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_sizes_product" ON "app"."product_sizes" USING btree ("company_id","product_id");