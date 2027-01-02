-- WASL NOX: atomic NXC gift transfers in the canonical Supabase ledger.
-- Depends on 002_nox_core_supabase_wallet.sql. Preparation only; do not apply to production yet.

CREATE TABLE IF NOT EXISTS nox_core.gift_catalog (
  gift_id text PRIMARY KEY CHECK (char_length(gift_id) BETWEEN 1 AND 64),
  price_nxc bigint NOT NULL CHECK (price_nxc > 0),
  xp_value bigint NOT NULL DEFAULT 0 CHECK (xp_value >= 0),
  icon_key text NOT NULL DEFAULT 'gift',
  effect_style text NOT NULL DEFAULT 'none',
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON nox_core.gift_catalog FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON nox_core.gift_catalog TO service_role;

INSERT INTO nox_core.gift_catalog(gift_id, price_nxc, xp_value, icon_key, effect_style, active)
VALUES
  ('gift_bolt', 10, 15, 'zap', 'gold_spark', true),
  ('gift_crown', 50, 75, 'crown', 'royal_burst', true),
  ('gift_rocket', 150, 220, 'rocket', 'meteor_flare', true),
  ('gift_diamond', 500, 750, 'gem', 'prism_nova', true)
ON CONFLICT (gift_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.nox_send_gift(
  p_sender_uid text,
  p_recipient_uid text,
  p_gift_id text,
  p_idempotency_key text,
  p_context_label text DEFAULT 'profile',
  p_live_session_id text DEFAULT NULL,
  p_request_fingerprint text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, nox_core
AS $$
DECLARE
  v_sender_id uuid;
  v_recipient_id uuid;
  v_price bigint;
  v_sender_balance bigint;
  v_sender_spent bigint;
  v_recipient_balance bigint;
  v_recipient_earned bigint;
  v_existing nox_core.wallet_transactions%ROWTYPE;
  v_tx_id uuid;
  v_sender_key text;
  v_recipient_key text;
  v_fingerprint text;
BEGIN
  IF p_sender_uid IS NULL OR char_length(p_sender_uid) NOT BETWEEN 1 AND 128
     OR p_recipient_uid IS NULL OR char_length(p_recipient_uid) NOT BETWEEN 1 AND 128
     OR p_sender_uid = p_recipient_uid
     OR p_gift_id IS NULL OR char_length(p_gift_id) NOT BETWEEN 1 AND 64
     OR p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 16 AND 128
     OR p_request_fingerprint IS NULL OR char_length(p_request_fingerprint) NOT BETWEEN 32 AND 128
     OR p_context_label IS NULL OR char_length(p_context_label) > 80
     OR (p_live_session_id IS NOT NULL AND char_length(p_live_session_id) > 128) THEN
    RAISE EXCEPTION 'Invalid gift request' USING ERRCODE = '22023';
  END IF;

  SELECT price_nxc INTO v_price
  FROM nox_core.gift_catalog
  WHERE gift_id = p_gift_id AND active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gift is unavailable' USING ERRCODE = '22023';
  END IF;

  v_sender_key := 'gift_send:' || p_idempotency_key;
  v_recipient_key := 'gift_receive:' || p_sender_uid || ':' || p_idempotency_key;
  v_fingerprint := p_request_fingerprint;

  -- Lock identities in stable order to avoid opposite-direction deadlocks.
  PERFORM id
  FROM nox_core.users
  WHERE firebase_uid IN (p_sender_uid, p_recipient_uid)
  ORDER BY firebase_uid
  FOR UPDATE;

  SELECT id INTO v_sender_id FROM nox_core.users
  WHERE firebase_uid = p_sender_uid AND status = 'active';
  IF v_sender_id IS NULL THEN
    RAISE EXCEPTION 'Sender account is unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_recipient_id FROM nox_core.users
  WHERE firebase_uid = p_recipient_uid AND status = 'active';
  IF v_recipient_id IS NULL THEN
    RAISE EXCEPTION 'Recipient account is unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing
  FROM nox_core.wallet_transactions
  WHERE user_id = v_sender_id AND idempotency_key = v_sender_key;
  IF FOUND THEN
    IF v_existing.type <> 'gift_send' OR v_existing.request_hash IS DISTINCT FROM v_fingerprint THEN
      RAISE EXCEPTION 'Idempotency key reused for a different gift' USING ERRCODE = '23505';
    END IF;
    SELECT balance_nxc INTO v_sender_balance FROM nox_core.wallets WHERE user_id = v_sender_id;
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', true, 'transactionId', v_existing.reference_id,
      'giftId', p_gift_id, 'amountNxc', v_existing.amount_nxc, 'balanceNxc', v_sender_balance
    );
  END IF;

  -- Lock wallets in stable identity order before checking balances.
  PERFORM user_id
  FROM nox_core.wallets
  WHERE user_id IN (v_sender_id, v_recipient_id)
  ORDER BY user_id
  FOR UPDATE;

  SELECT balance_nxc, total_spent_nxc
    INTO v_sender_balance, v_sender_spent
  FROM nox_core.wallets WHERE user_id = v_sender_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sender wallet is not provisioned' USING ERRCODE = '23503';
  END IF;

  SELECT balance_nxc, total_earned_nxc
    INTO v_recipient_balance, v_recipient_earned
  FROM nox_core.wallets WHERE user_id = v_recipient_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recipient wallet is not provisioned' USING ERRCODE = '23503';
  END IF;

  IF v_sender_balance < v_price THEN
    RAISE EXCEPTION 'Insufficient NXC balance' USING ERRCODE = '23514';
  END IF;
  IF v_recipient_balance > 9223372036854775807 - v_price
     OR v_recipient_earned > 9223372036854775807 - v_price
     OR v_sender_spent > 9223372036854775807 - v_price THEN
    RAISE EXCEPTION 'Wallet amount overflow' USING ERRCODE = '22003';
  END IF;

  v_tx_id := gen_random_uuid();
  INSERT INTO nox_core.wallet_transactions(
    id, user_id, type, amount_nxc, direction, reference_id, idempotency_key, request_hash, note
  ) VALUES (
    v_tx_id, v_sender_id, 'gift_send', v_price, 'debit', v_tx_id::text,
    v_sender_key, v_fingerprint, 'Gift sent: ' || p_gift_id
  );

  INSERT INTO nox_core.wallet_transactions(
    user_id, type, amount_nxc, direction, reference_id, idempotency_key, request_hash, note
  ) VALUES (
    v_recipient_id, 'gift_receive', v_price, 'credit', v_tx_id::text,
    v_recipient_key, v_fingerprint, 'Gift received: ' || p_gift_id
  );

  UPDATE nox_core.wallets
  SET balance_nxc = balance_nxc - v_price,
      total_spent_nxc = total_spent_nxc + v_price,
      updated_at = now()
  WHERE user_id = v_sender_id;

  UPDATE nox_core.wallets
  SET balance_nxc = balance_nxc + v_price,
      total_earned_nxc = total_earned_nxc + v_price,
      updated_at = now()
  WHERE user_id = v_recipient_id;

  RETURN jsonb_build_object(
    'ok', true, 'duplicate', false, 'transactionId', v_tx_id::text,
    'giftId', p_gift_id, 'amountNxc', v_price,
    'balanceNxc', v_sender_balance - v_price
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nox_send_gift(text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nox_send_gift(text, text, text, text, text, text, text) TO service_role;


CREATE OR REPLACE FUNCTION public.nox_get_gift_catalog()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, nox_core
AS $$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', gift_id, 'priceNxc', price_nxc, 'xpValue', xp_value,
        'iconKey', icon_key, 'effectStyle', effect_style,
        'active', active, 'updatedAt', updated_at
      ) ORDER BY price_nxc, gift_id
    ),
    '[]'::jsonb
  )
  FROM nox_core.gift_catalog
  WHERE active = true;
$$;

REVOKE ALL ON FUNCTION public.nox_get_gift_catalog() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nox_get_gift_catalog() TO service_role;
