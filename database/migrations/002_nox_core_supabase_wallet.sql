-- WASL NOX: Supabase is the canonical durable store for NXC.
-- Isolated schema: does not alter the existing NOX/NOX-REELS coin wallet tables.
-- Apply only after review on an isolated Supabase development branch.

CREATE SCHEMA IF NOT EXISTS nox_core;

CREATE TABLE IF NOT EXISTS nox_core.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL UNIQUE
    CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nox_core.wallets (
  user_id uuid PRIMARY KEY REFERENCES nox_core.users(id) ON DELETE RESTRICT,
  balance_nxc bigint NOT NULL DEFAULT 0 CHECK (balance_nxc >= 0),
  total_earned_nxc bigint NOT NULL DEFAULT 0 CHECK (total_earned_nxc >= 0),
  total_spent_nxc bigint NOT NULL DEFAULT 0 CHECK (total_spent_nxc >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nox_core.wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES nox_core.users(id) ON DELETE RESTRICT,
  type text NOT NULL CHECK (type IN (
    'welcome_bonus', 'recharge', 'gift_send', 'gift_receive',
    'game_reward', 'frame_purchase', 'vip_purchase', 'video_unlock',
    'store_purchase', 'payout_reserve', 'payout_refund', 'admin_adjust'
  )),
  amount_nxc bigint NOT NULL CHECK (amount_nxc > 0),
  direction text NOT NULL CHECK (direction IN ('credit', 'debit')),
  reference_id text,
  idempotency_key text NOT NULL,
  request_hash text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT nox_nxc_wallet_tx_idempotency UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS nox_nxc_wallet_tx_user_created_idx
  ON nox_core.wallet_transactions (user_id, created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION nox_core.reject_wallet_transaction_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, nox_core
AS $$
BEGIN
  RAISE EXCEPTION 'NXC wallet transactions are immutable';
END;
$$;

DROP TRIGGER IF EXISTS nox_nxc_wallet_transactions_immutable
  ON nox_core.wallet_transactions;
CREATE TRIGGER nox_nxc_wallet_transactions_immutable
  BEFORE UPDATE OR DELETE ON nox_core.wallet_transactions
  FOR EACH ROW EXECUTE FUNCTION nox_core.reject_wallet_transaction_mutation();

ALTER TABLE nox_core.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE nox_core.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE nox_core.wallet_transactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON SCHEMA nox_core FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA nox_core FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA nox_core TO service_role;
GRANT SELECT, INSERT, UPDATE ON nox_core.users, nox_core.wallets TO service_role;
GRANT SELECT, INSERT ON nox_core.wallet_transactions TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA nox_core TO service_role;

CREATE OR REPLACE FUNCTION public.nox_ensure_welcome_wallet(p_firebase_uid text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, nox_core
AS $$
DECLARE
  v_user_id uuid;
  v_balance bigint;
  v_earned bigint;
  v_tx nox_core.wallet_transactions%ROWTYPE;
  v_key text;
BEGIN
  IF p_firebase_uid IS NULL OR char_length(p_firebase_uid) < 1
     OR char_length(p_firebase_uid) > 128 THEN
    RAISE EXCEPTION 'Invalid Firebase identity' USING ERRCODE = '22023';
  END IF;

  v_key := 'welcome_bonus:' || p_firebase_uid;

  INSERT INTO nox_core.users(firebase_uid)
  VALUES (p_firebase_uid)
  ON CONFLICT (firebase_uid) DO NOTHING;

  SELECT id INTO STRICT v_user_id
  FROM nox_core.users
  WHERE firebase_uid = p_firebase_uid
  FOR UPDATE;

  IF EXISTS (SELECT 1 FROM nox_core.users WHERE id = v_user_id AND status <> 'active') THEN
    RAISE EXCEPTION 'Account is not active' USING ERRCODE = '42501';
  END IF;

  INSERT INTO nox_core.wallets(user_id)
  VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT balance_nxc, total_earned_nxc
    INTO STRICT v_balance, v_earned
  FROM nox_core.wallets
  WHERE user_id = v_user_id
  FOR UPDATE;

  SELECT * INTO v_tx
  FROM nox_core.wallet_transactions
  WHERE user_id = v_user_id AND idempotency_key = v_key;

  IF FOUND THEN
    IF v_tx.type <> 'welcome_bonus' OR v_tx.amount_nxc <> 100
       OR v_tx.direction <> 'credit' THEN
      RAISE EXCEPTION 'Welcome grant integrity check failed' USING ERRCODE = '23514';
    END IF;
    RETURN jsonb_build_object(
      'granted', false, 'status', 'already_granted',
      'amountNxc', 100, 'balanceNxc', v_balance
    );
  END IF;

  -- A pre-existing non-zero wallet without its grant record is inconsistent.
  -- Fail closed rather than silently minting funds or repairing financial data.
  IF v_balance <> 0 OR v_earned <> 0 THEN
    RAISE EXCEPTION 'Wallet exists without its welcome grant; reconciliation required'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO nox_core.wallet_transactions(
    user_id, type, amount_nxc, direction, idempotency_key, note
  ) VALUES (
    v_user_id, 'welcome_bonus', 100, 'credit', v_key,
    'WASL NOX new-account welcome grant'
  );

  UPDATE nox_core.wallets
  SET balance_nxc = 100,
      total_earned_nxc = 100,
      updated_at = now()
  WHERE user_id = v_user_id;

  RETURN jsonb_build_object(
    'granted', true, 'status', 'granted',
    'amountNxc', 100, 'balanceNxc', 100
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.nox_get_wallet(p_firebase_uid text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, nox_core
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_firebase_uid IS NULL OR char_length(p_firebase_uid) < 1
     OR char_length(p_firebase_uid) > 128 THEN
    RAISE EXCEPTION 'Invalid Firebase identity' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
    'balanceNxc', w.balance_nxc,
    'totalEarnedNxc', w.total_earned_nxc,
    'totalSpentNxc', w.total_spent_nxc,
    'updatedAt', w.updated_at
  )
  INTO v_result
  FROM nox_core.users u
  JOIN nox_core.wallets w ON w.user_id = u.id
  WHERE u.firebase_uid = p_firebase_uid AND u.status = 'active';

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.nox_ensure_welcome_wallet(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.nox_get_wallet(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nox_ensure_welcome_wallet(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.nox_get_wallet(text) TO service_role;
