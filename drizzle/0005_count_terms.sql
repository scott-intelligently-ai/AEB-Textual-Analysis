CREATE TABLE "count_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "count_terms" (
	"id" serial PRIMARY KEY NOT NULL,
	"text" text NOT NULL,
	"variants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"group_id" integer
);
--> statement-breakpoint
ALTER TABLE "count_terms" ADD CONSTRAINT "count_terms_group_id_count_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."count_groups"("id") ON DELETE set null ON UPDATE no action;
