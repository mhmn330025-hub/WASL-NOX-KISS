#!/usr/bin/env bash
set -euo pipefail

# Runs only against the disposable PostgreSQL service provisioned by GitHub Actions.
psql -v ON_ERROR_STOP=1 <<'SQL'
SELECT public.nox_ensure_welcome_wallet('ci-concurrent-user');
SQL

request_one="$(psql -X -A -t -v ON_ERROR_STOP=1 -c "SELECT public.nox_create_recharge_request('ci-concurrent-user','pkg_usd_5','USD',5,'01000000000','CI-CONCURRENT-TRANSFER-001','ci-concurrent-key-001',repeat('d',64))->'request'->>'id';")"
request_two="$(psql -X -A -t -v ON_ERROR_STOP=1 -c "SELECT public.nox_create_recharge_request('ci-concurrent-user','pkg_usd_5','USD',5,'01000000000','CI-CONCURRENT-TRANSFER-002','ci-concurrent-key-002',repeat('e',64))->'request'->>'id';")"

if [[ -z "$request_one" || -z "$request_two" ]]; then
  echo "Failed to create concurrent recharge requests" >&2
  exit 1
fi

# Different pending requests for the same user race to claim the one-time bonus.
psql -X -A -t -v ON_ERROR_STOP=1 -c "SELECT public.nox_review_recharge_request('$request_one','approve','ci-admin',NULL);" > /tmp/nox-review-one.log 2>&1 &
pid_one=$!
psql -X -A -t -v ON_ERROR_STOP=1 -c "SELECT public.nox_review_recharge_request('$request_two','approve','ci-admin',NULL);" > /tmp/nox-review-two.log 2>&1 &
pid_two=$!

wait "$pid_one" || { cat /tmp/nox-review-one.log; exit 1; }
wait "$pid_two" || { cat /tmp/nox-review-two.log; exit 1; }

psql -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
  v_balance bigint;
  v_bonus bigint;
  v_ledger_count integer;
  v_bonus_count integer;
BEGIN
  SELECT w.balance_nxc INTO STRICT v_balance
  FROM nox_core.wallets w
  JOIN nox_core.users u ON u.id=w.user_id
  WHERE u.firebase_uid='ci-concurrent-user';

  SELECT COALESCE(sum(first_recharge_bonus_nxc),0) INTO v_bonus
  FROM nox_core.recharge_requests r
  JOIN nox_core.users u ON u.id=r.user_id
  WHERE u.firebase_uid='ci-concurrent-user' AND r.status='approved';

  SELECT count(*) INTO v_bonus_count
  FROM nox_core.recharge_requests r
  JOIN nox_core.users u ON u.id=r.user_id
  WHERE u.firebase_uid='ci-concurrent-user' AND r.status='approved' AND r.first_recharge_bonus_nxc > 0;

  SELECT count(*) INTO v_ledger_count
  FROM nox_core.wallet_transactions tx
  JOIN nox_core.users u ON u.id=tx.user_id
  WHERE u.firebase_uid='ci-concurrent-user' AND tx.type='recharge';

  IF v_bonus <> 10000 OR v_bonus_count <> 1 THEN
    RAISE EXCEPTION 'Concurrent first-recharge bonus must be exactly one 10000 NXC grant; sum %, count %', v_bonus, v_bonus_count;
  END IF;
  IF v_balance <> 30100 THEN
    RAISE EXCEPTION 'Concurrent recharge balance must be 30100 NXC, got %', v_balance;
  END IF;
  IF v_ledger_count <> 2 THEN
    RAISE EXCEPTION 'Expected exactly two recharge ledger entries, got %', v_ledger_count;
  END IF;
END;
$$;
SQL

echo "Concurrent recharge approval test passed."
