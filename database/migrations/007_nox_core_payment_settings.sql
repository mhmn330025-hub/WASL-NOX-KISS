-- Canonical payment destination settings in Supabase.
-- Apply only after the existing nox_core migrations are validated and a safe rollout is approved.
CREATE TABLE IF NOT EXISTS nox_core.payment_settings (
  setting_key text PRIMARY KEY CHECK (setting_key = 'vodafone_cash'),
  destination_number text NOT NULL DEFAULT '' CHECK (
    destination_number = '' OR destination_number ~ '^[0-9+() -]{8,30}$'
  ),
  instructions text NOT NULL DEFAULT 'حوّل المبلغ إلى رقم Vodafone Cash المعروض ثم أرسل مرجع التحويل للمراجعة.'
    CHECK (char_length(instructions) <= 600),
  updated_by_firebase_uid text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE nox_core.payment_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nox_core.payment_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON nox_core.payment_settings TO service_role;

INSERT INTO nox_core.payment_settings(setting_key, destination_number, instructions)
VALUES ('vodafone_cash', '', 'حوّل المبلغ إلى رقم Vodafone Cash المعروض ثم أرسل مرجع التحويل للمراجعة.')
ON CONFLICT (setting_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.nox_get_payment_settings()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, nox_core
AS $$
  SELECT jsonb_build_object(
    'method', 'vodafone_cash',
    'destinationNumber', destination_number,
    'instructions', instructions,
    'updatedAt', updated_at
  )
  FROM nox_core.payment_settings
  WHERE setting_key = 'vodafone_cash';
$$;

CREATE OR REPLACE FUNCTION public.nox_admin_set_payment_settings(
  p_admin_firebase_uid text,
  p_destination_number text,
  p_instructions text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, nox_core
AS $$
DECLARE
  v_number text := btrim(COALESCE(p_destination_number, ''));
  v_instructions text := COALESCE(NULLIF(btrim(p_instructions), ''),
    'حوّل المبلغ إلى رقم Vodafone Cash المعروض ثم أرسل مرجع التحويل للمراجعة.');
BEGIN
  IF p_admin_firebase_uid IS NULL OR char_length(btrim(p_admin_firebase_uid)) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'invalid_financial_admin';
  END IF;
  IF char_length(v_number) > 30 OR (v_number <> '' AND v_number !~ '^[0-9+() -]{8,30}$') THEN
    RAISE EXCEPTION 'invalid_vodafone_cash_number';
  END IF;
  IF char_length(v_instructions) > 600 THEN
    RAISE EXCEPTION 'invalid_payment_instructions';
  END IF;

  INSERT INTO nox_core.payment_settings(setting_key, destination_number, instructions,
    updated_by_firebase_uid, updated_at)
  VALUES ('vodafone_cash', v_number, v_instructions, p_admin_firebase_uid, now())
  ON CONFLICT (setting_key) DO UPDATE SET
    destination_number = EXCLUDED.destination_number,
    instructions = EXCLUDED.instructions,
    updated_by_firebase_uid = EXCLUDED.updated_by_firebase_uid,
    updated_at = now();

  RETURN public.nox_get_payment_settings();
END;
$$;

REVOKE ALL ON FUNCTION public.nox_get_payment_settings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.nox_admin_set_payment_settings(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nox_get_payment_settings() TO service_role;
GRANT EXECUTE ON FUNCTION public.nox_admin_set_payment_settings(text,text,text) TO service_role;
