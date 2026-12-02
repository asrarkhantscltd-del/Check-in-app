CREATE TYPE "public"."check_in_status" AS ENUM('GREEN', 'AMBER', 'RED');--> statement-breakpoint
CREATE TYPE "public"."community_type" AS ENUM('PERSONAL', 'ORGANISATION');--> statement-breakpoint
CREATE TYPE "public"."community_visibility" AS ENUM('ALL_SEE_ALL', 'ADMIN_ONLY');--> statement-breakpoint
CREATE TYPE "public"."connection_status" AS ENUM('PENDING', 'ACCEPTED', 'REMOVED');--> statement-breakpoint
CREATE TYPE "public"."member_role" AS ENUM('MEMBER', 'ADMIN', 'LINE_MANAGER', 'MH_FIRST_AIDER');--> statement-breakpoint
CREATE TYPE "public"."organisation_type" AS ENUM('COMPANY', 'CHARITY', 'CLUB');--> statement-breakpoint
CREATE TYPE "public"."sms_type" AS ENUM('VERIFY', 'INVITE', 'REMINDER', 'RED_ALERT');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('TRIAL', 'ACTIVE', 'GRACE', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('INDIVIDUAL', 'ORG_ADMIN', 'ORG_MEMBER', 'ADMIN');--> statement-breakpoint
CREATE TABLE "alert_subscriptions" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"subscriber_user_id" varchar(36) NOT NULL,
	"target_user_id" varchar(36) NOT NULL,
	"channel" text DEFAULT 'SMS' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cares" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"check_in_id" varchar(36) NOT NULL,
	"user_id" varchar(36) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "check_ins" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"user_id" varchar(36) NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"image_url" text,
	"is_anonymous" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "communities" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"organisation_id" varchar(36),
	"owner_user_id" varchar(36) NOT NULL,
	"visibility_mode" text DEFAULT 'ALL_SEE_ALL' NOT NULL,
	"invite_code" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "communities_invite_code_unique" UNIQUE("invite_code")
);
--> statement-breakpoint
CREATE TABLE "community_memberships" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"community_id" varchar(36) NOT NULL,
	"user_id" varchar(36) NOT NULL,
	"role" text DEFAULT 'MEMBER' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organisations" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"invite_code" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "organisations_invite_code_unique" UNIQUE("invite_code")
);
--> statement-breakpoint
CREATE TABLE "pending_invites" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"inviter_user_id" varchar(36) NOT NULL,
	"invitee_name" text NOT NULL,
	"invitee_mobile" text NOT NULL,
	"target_mobile_e164" text NOT NULL,
	"will_pay_for_invitee" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp,
	"used_at" timestamp,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "personal_connections" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"user_a_id" varchar(36) NOT NULL,
	"user_b_id" varchar(36) NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "privacy_settings" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"user_id" varchar(36) NOT NULL,
	"share_status_with_connections" boolean DEFAULT true NOT NULL,
	"share_note_with_connections" boolean DEFAULT true NOT NULL,
	"allow_alert_subscriptions" boolean DEFAULT true NOT NULL,
	"show_in_community_feed" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_settings_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "reminder_preferences" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"user_id" varchar(36) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"time" text DEFAULT '09:00' NOT NULL,
	"channel" text DEFAULT 'PUSH' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "reminder_preferences_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "sms_logs" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"user_id" varchar(36) NOT NULL,
	"type" text NOT NULL,
	"to_number" text NOT NULL,
	"cost" text,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sms_usage" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"user_id" varchar(36) NOT NULL,
	"month_key" text NOT NULL,
	"count_sent" integer DEFAULT 0 NOT NULL,
	"monthly_limit" integer DEFAULT 40 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"payer_type" text NOT NULL,
	"payer_id" varchar(36) NOT NULL,
	"beneficiary_user_id" varchar(36) NOT NULL,
	"status" text DEFAULT 'TRIAL' NOT NULL,
	"trial_end_at" timestamp,
	"grace_end_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"mobile" text NOT NULL,
	"email" text,
	"is_adult_confirmed" boolean DEFAULT false NOT NULL,
	"country" text NOT NULL,
	"password" text NOT NULL,
	"role" text DEFAULT 'INDIVIDUAL' NOT NULL,
	"mobile_verified" boolean DEFAULT false NOT NULL,
	"avatar_url" text,
	"organisation_id" varchar(36),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_mobile_unique" UNIQUE("mobile")
);
--> statement-breakpoint
CREATE TABLE "verification_codes" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"mobile" text NOT NULL,
	"code" varchar(4) NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
