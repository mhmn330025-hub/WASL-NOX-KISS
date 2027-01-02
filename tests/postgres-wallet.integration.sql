-- Runs only against the disposable PostgreSQL service in CI.
\set ON_ERROR_STOP on

SELECT public.nox_ensure_welcome_wallet('ci-sender');
SELECT public.nox_ensure_welcome_wallet('ci-recipient');
SELECT public.nox_ensure_welcome_wallet('ci-recharge-user');

DO $$
DECLARE
  v jsonb;
  v_balance bigint;
  v_earned bigint;
  v_count integer;
  v_request_one uuid;
  v_request_two uuid;
  v_review jsonb;
BEGIN
  -- Payment destination is stored in Supabase and can be blank to disable manual top-ups.
  v := public.nox_get_payment_settings();
  IF v->>'method' <> 'vodafone_cash' OR COALESCE(v->>'destinationNumber','x') <> '' THEN
    RAISE EXCEPTION 'payment settings should start disabled: %',v;
  END IF;
  v := public.nox_admin_set_payment_settings(
    'ci-financial-admin','01012345678','تعليمات اختبار Vodafone Cash'
  );
  IF v->>'destinationNumber' <> '01012345678'
     OR v->>'instructions' <> 'تعليمات اختبار Vodafone Cash' THEN
    RAISE EXCEPTION 'payment settings update failed: %',v;
  END IF;
  v := public.nox_admin_set_payment_settings('ci-financial-admin','','');
  IF COALESCE(v->>'destinationNumber','x') <> '' THEN
    RAISE EXCEPTION 'blank destination did not disable top-ups: %',v;
  END IF;

  -- Welcome grant is durable and idempotent.
  v := public.nox_ensure_welcome_wallet('ci-sender');
  IF v->>'granted' <> 'false' OR (v->>'balanceNxc')::bigint <> 100 THEN
    RAISE EXCEPTION 'welcome grant retry failed: %', v;
  END IF;

  -- Test the gift RPC against an explicitly activated test-only catalog row.
  UPDATE nox_core.gift_catalog SET active=true WHERE gift_id='gift_bolt';
  v := public.nox_send_gift(
    'ci-sender','ci-recipient','gift_bolt','ci-gift-idempotency-0001',
    'ci-test',NULL,repeat('a',64)
  );
  IF v->>'ok' <> 'true' OR v->>'duplicate' <> 'false' OR (v->>'amountNxc')::bigint <> 10 THEN
    RAISE EXCEPTION 'gift transfer failed: %', v;
  END IF;
  v := public.nox_send_gift(
    'ci-sender','ci-recipient','gift_bolt','ci-gift-idempotency-0001',
    'ci-test',NULL,repeat('a',64)
  );
  IF v->>'duplicate' <> 'true' THEN
    RAISE EXCEPTION 'gift retry was not idempotent: %', v;
  END IF;
  SELECT balance_nxc INTO v_balance FROM nox_core.wallets w
    JOIN nox_core.users u ON u.id=w.user_id WHERE u.firebase_uid='ci-sender';
  IF v_balance <> 90 THEN RAISE EXCEPTION 'sender gift balance mismatch: %',v_balance; END IF;
  SELECT balance_nxc INTO v_balance FROM nox_core.wallets w
    JOIN nox_core.users u ON u.id=w.user_id WHERE u.firebase_uid='ci-recipient';
  IF v_balance <> 110 THEN RAISE EXCEPTION 'recipient gift balance mismatch: %',v_balance; END IF;

  -- First recharge stacks with package bonus and is credited only once.
  v := public.nox_create_recharge_request(
    'ci-recharge-user','pkg_usd_15','USD',15,'01000000000',
    'CI-TRANSFER-FIRST-001','ci-recharge-key-first-001',repeat('b',64)
  );
  v_request_one := (v->'request'->>'id')::uuid;
  v_review := public.nox_review_recharge_request(v_request_one,'approve','ci-admin',NULL);
  IF (v_review->>'creditedNxc')::bigint <> 63000
     OR (v_review->>'firstRechargeBonusNxc')::bigint <> 30000 THEN
    RAISE EXCEPTION 'first recharge bonus/package stacking mismatch: %',v_review;
  END IF;
  v_review := public.nox_review_recharge_request(v_request_one,'approve','ci-admin',NULL);
  IF v_review->>'duplicate' <> 'true' THEN
    RAISE EXCEPTION 'recharge approval retry was not idempotent: %',v_review;
  END IF;

  -- A later recharge must not receive the first-recharge bonus again.
  v := public.nox_create_recharge_request(
    'ci-recharge-user','pkg_usd_5','USD',5,'01000000000',
    'CI-TRANSFER-SECOND-001','ci-recharge-key-second-001',repeat('c',64)
  );
  v_request_two := (v->'request'->>'id')::uuid;
  v_review := public.nox_review_recharge_request(v_request_two,'approve','ci-admin',NULL);
  IF (v_review->>'creditedNxc')::bigint <> 10000
     OR (v_review->>'firstRechargeBonusNxc')::bigint <> 0 THEN
    RAISE EXCEPTION 'later recharge unexpectedly received first bonus: %',v_review;
  END IF;

  SELECT balance_nxc,total_earned_nxc INTO v_balance,v_earned
  FROM nox_core.wallets w JOIN nox_core.users u ON u.id=w.user_id
  WHERE u.firebase_uid='ci-recharge-user';
  IF v_balance <> 73100 OR v_earned <> 73100 THEN
    RAISE EXCEPTION 'recharge wallet totals mismatch: balance %, earned %',v_balance,v_earned;
  END IF;
  SELECT count(*) INTO v_count FROM nox_core.wallet_transactions
  WHERE user_id=(SELECT id FROM nox_core.users WHERE firebase_uid='ci-recharge-user')
    AND type='recharge';
  IF v_count <> 2 THEN RAISE EXCEPTION 'expected exactly two recharge ledger rows, got %',v_count; END IF;
END;
$$;
