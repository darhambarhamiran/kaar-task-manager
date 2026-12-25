ALTER TABLE "users" ADD COLUMN "passwordHash" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_local_unique" ON "users" USING btree ("email") WHERE "users"."loginMethod" = 'local';