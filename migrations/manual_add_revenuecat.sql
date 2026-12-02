-- RevenueCat (in-app purchase) migration.
-- Adds IAP source-of-truth fields to subscriptions, a RevenueCat webhook event
-- log for idempotency, and a family-member action audit trail powering the
-- swap/removal cooldown. Safe to run more than once.

-- 1. IAP fields on subscriptions.
--    store: APP_STORE | PLAY_STORE | STRIPE | PROMOTIONAL
ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS store text,
  ADD COLUMN IF NOT EXISTS product_id text,
  ADD COLUMN IF NOT EXISTS entitlement text,
  ADD COLUMN IF NOT EXISTS revenuecat_user_id text;

-- Backfill: existing rows with a Stripe subscription are grandfathered legacy subs.
UPDATE subscriptions
  SET store = 'STRIPE'
  WHERE store IS NULL AND stripe_subscription_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscriptions_revenuecat_user_id
  ON subscriptions (revenuecat_user_id);

-- 2. RevenueCat webhook events (idempotency).
CREATE TABLE IF NOT EXISTS revenuecat_events (
  id varchar(36) PRIMARY KEY,
  event_id text NOT NULL UNIQUE,
  type text NOT NULL,
  app_user_id text,
  processed_at timestamp NOT NULL DEFAULT now(),
  payload_json text,
  status text NOT NULL DEFAULT 'PROCESSED',
  error text
);

-- 3. Family member action audit (swap/removal cooldown).
CREATE TABLE IF NOT EXISTS family_member_actions (
  id varchar(36) PRIMARY KEY,
  sponsor_user_id varchar(36) NOT NULL,
  dependent_user_id varchar(36),
  action text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_family_member_actions_sponsor_created
  ON family_member_actions (sponsor_user_id, created_at);
