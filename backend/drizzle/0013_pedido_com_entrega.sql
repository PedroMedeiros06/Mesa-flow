ALTER TYPE "app"."order_status" ADD VALUE 'saiu' BEFORE 'entregue';--> statement-breakpoint
ALTER TABLE "app"."orders" DROP CONSTRAINT "orders_totals";--> statement-breakpoint
ALTER TABLE "app"."orders" ADD COLUMN "delivery_address" jsonb;--> statement-breakpoint
ALTER TABLE "app"."orders" ADD COLUMN "delivery_fee_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."orders" ADD CONSTRAINT "orders_delivery_fee" CHECK ("app"."orders"."delivery_fee_cents" = 0 or ("app"."orders"."delivery_address" is not null and "app"."orders"."delivery_fee_cents" between 0 and 20000));--> statement-breakpoint
ALTER TABLE "app"."orders" ADD CONSTRAINT "orders_totals" CHECK ("app"."orders"."subtotal_cents" >= 0 and "app"."orders"."discount_cents" between 0 and "app"."orders"."subtotal_cents" and "app"."orders"."total_cents" = "app"."orders"."subtotal_cents" - "app"."orders"."discount_cents" + "app"."orders"."delivery_fee_cents");