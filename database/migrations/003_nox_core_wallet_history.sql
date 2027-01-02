-- WASL NOX: bounded read access to the canonical Supabase NXC ledger.
-- Depends on 002_nox_core_supabase_wallet.sql. Preparation only; do not apply to production yet.

CREATE OR REPLACE FUNCTION public.nox_get_wallet_transactions(
  p_firebase_uid text,
  p_limit integer DEFAULT 40
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, nox_core
AS $$
DECLARE
  v_result jsonb;
  v_limit integer;
BEGIN
  IF p_firebase_uid IS NULL OR char_length(p_firebase_uid) < 1
     OR char_length(p_firebase_uid) > 128 THEN
    RAISE EXCEPTION 'Invalid Firebase identity' USING ERRCODE = '22023';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 40), 1), 100);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', page.id,
        'type', page.type,
        'amountNxc', page.amount_nxc,
        'direction', page.direction,
        'referenceId', page.reference_id,
        'idempotencyKey', page.idempotency_key,
        'note', page.note,
        'createdAt', page.created_at
      ) ORDER BY page.created_at DESC, page.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT tx.id, tx.type, tx.amount_nxc, tx.direction, tx.reference_id,
           tx.idempotency_key, tx.note, tx.created_at
    FROM nox_core.users u
    JOIN nox_core.wallet_transactions tx ON tx.user_id = u.id
    WHERE u.firebase_uid = p_firebase_uid AND u.status = 'active'
    ORDER BY tx.created_at DESC, tx.id DESC
    LIMIT v_limit
  ) AS page;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.nox_get_wallet_transactions(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nox_get_wallet_transactions(text, integer) TO service_role;
