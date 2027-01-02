-- WASL NOX canonical NXC recharge workflow.
-- Depends on 002_nox_core_supabase_wallet.sql and 003_nox_core_wallet_history.sql.
-- Repository migration only; do not apply to production until rollout approval.

ALTER TABLE nox_core.wallets
  ADD COLUMN IF NOT EXISTS first_recharge_at timestamptz;

CREATE TABLE IF NOT EXISTS nox_core.recharge_packages (
  id text PRIMARY KEY CHECK (id ~ '^pkg_usd_[0-9]+$'),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 80),
  price_usd numeric(10,2) NOT NULL CHECK (price_usd > 0),
  base_nxc bigint NOT NULL CHECK (base_nxc > 0),
  bonus_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (bonus_percent >= 0 AND bonus_percent <= 100),
  bonus_nxc bigint NOT NULL DEFAULT 0 CHECK (bonus_nxc >= 0),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (base_nxc = round(price_usd * 2000)),
  CHECK (bonus_nxc = round(base_nxc * bonus_percent / 100))
);

INSERT INTO nox_core.recharge_packages
  (id,title,price_usd,base_nxc,bonus_percent,bonus_nxc,active,sort_order)
VALUES
  ('pkg_usd_1','باقة البداية',1,2000,0,0,true,1),
  ('pkg_usd_5','باقة المبدعين',5,10000,0,0,true,2),
  ('pkg_usd_10','باقة النشاط',10,20000,0,0,true,3),
  ('pkg_usd_15','باقة التميز',15,30000,10,3000,true,4),
  ('pkg_usd_20','باقة الاحتراف',20,40000,20,8000,true,5),
  ('pkg_usd_50','باقة الأسطورة',50,100000,100,100000,true,6)
ON CONFLICT (id) DO UPDATE SET
  title=EXCLUDED.title, price_usd=EXCLUDED.price_usd, base_nxc=EXCLUDED.base_nxc,
  bonus_percent=EXCLUDED.bonus_percent, bonus_nxc=EXCLUDED.bonus_nxc,
  active=EXCLUDED.active, sort_order=EXCLUDED.sort_order, updated_at=now();

CREATE TABLE IF NOT EXISTS nox_core.recharge_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES nox_core.users(id) ON DELETE RESTRICT,
  package_id text NOT NULL REFERENCES nox_core.recharge_packages(id) ON DELETE RESTRICT,
  price_usd numeric(10,2) NOT NULL CHECK (price_usd > 0),
  base_nxc bigint NOT NULL CHECK (base_nxc > 0),
  package_bonus_nxc bigint NOT NULL DEFAULT 0 CHECK (package_bonus_nxc >= 0),
  first_recharge_bonus_nxc bigint NOT NULL DEFAULT 0 CHECK (first_recharge_bonus_nxc >= 0),
  total_nxc bigint NOT NULL CHECK (total_nxc > 0),
  currency_code text NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  local_amount numeric(14,2) NOT NULL CHECK (local_amount > 0),
  sender_phone text NOT NULL CHECK (char_length(sender_phone) BETWEEN 7 AND 24),
  transfer_reference text NOT NULL CHECK (char_length(transfer_reference) BETWEEN 4 AND 120),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 16 AND 128),
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  reviewed_by_firebase_uid text,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  credited_at timestamptz,
  CONSTRAINT nox_recharge_idempotency UNIQUE(user_id,idempotency_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS nox_recharge_transfer_reference_unique
  ON nox_core.recharge_requests (lower(btrim(transfer_reference)));
CREATE INDEX IF NOT EXISTS nox_recharge_user_created_idx
  ON nox_core.recharge_requests (user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS nox_recharge_status_created_idx
  ON nox_core.recharge_requests (status,created_at DESC);

ALTER TABLE nox_core.recharge_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE nox_core.recharge_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nox_core.recharge_packages,noX_core.recharge_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON nox_core.recharge_packages TO service_role;
GRANT SELECT,INSERT,UPDATE ON nox_core.recharge_requests TO service_role;

CREATE OR REPLACE FUNCTION public.nox_get_recharge_packages()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id',p.id,'title',p.title,'priceUsd',p.price_usd,
    'baseNxc',p.base_nxc,'bonusPercent',p.bonus_percent,
    'bonusNxc',p.bonus_nxc,'totalNxc',p.base_nxc+p.bonus_nxc
  ) ORDER BY p.sort_order),'[]'::jsonb)
  FROM nox_core.recharge_packages p WHERE p.active=true;
$$;

CREATE OR REPLACE FUNCTION public.nox_create_recharge_request(
  p_firebase_uid text,
  p_package_id text,
  p_currency_code text,
  p_local_amount numeric,
  p_sender_phone text,
  p_transfer_reference text,
  p_idempotency_key text,
  p_request_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_package nox_core.recharge_packages%ROWTYPE;
  v_request nox_core.recharge_requests%ROWTYPE;
  v_first_bonus bigint := 0;
BEGIN
  IF p_firebase_uid IS NULL OR char_length(p_firebase_uid) NOT BETWEEN 1 AND 128
     OR p_package_id IS NULL OR char_length(p_package_id)>40
     OR p_currency_code IS NULL OR p_currency_code !~ '^[A-Z]{3}$'
     OR p_local_amount IS NULL OR p_local_amount<=0
     OR p_sender_phone IS NULL OR char_length(btrim(p_sender_phone)) NOT BETWEEN 7 AND 24
     OR p_transfer_reference IS NULL OR char_length(btrim(p_transfer_reference)) NOT BETWEEN 4 AND 120
     OR p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 16 AND 128
     OR p_request_hash IS NULL OR p_request_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'invalid_recharge_request' USING ERRCODE='22023';
  END IF;

  PERFORM public.nox_ensure_welcome_wallet(p_firebase_uid);

  SELECT id INTO STRICT v_user_id FROM nox_core.users
   WHERE firebase_uid=p_firebase_uid AND status='active' FOR UPDATE;
  SELECT * INTO STRICT v_package FROM nox_core.recharge_packages
   WHERE id=p_package_id AND active=true;

  SELECT * INTO v_request FROM nox_core.recharge_requests
   WHERE user_id=v_user_id AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_request.request_hash<>p_request_hash THEN
      RAISE EXCEPTION 'recharge_idempotency_conflict' USING ERRCODE='23505';
    END IF;
    RETURN jsonb_build_object('ok',true,'duplicate',true,'request',jsonb_build_object(
      'id',v_request.id,'status',v_request.status,'packageId',v_request.package_id,
      'amountNxc',v_request.total_nxc,'priceUsd',v_request.price_usd,
      'currencyCode',v_request.currency_code,'localAmount',v_request.local_amount,
      'createdAt',v_request.created_at));
  END IF;

  INSERT INTO nox_core.recharge_requests(
    user_id,package_id,price_usd,base_nxc,package_bonus_nxc,
    first_recharge_bonus_nxc,total_nxc,currency_code,local_amount,
    sender_phone,transfer_reference,idempotency_key,request_hash
  ) VALUES (
    v_user_id,v_package.id,v_package.price_usd,v_package.base_nxc,v_package.bonus_nxc,
    v_first_bonus,v_package.base_nxc+v_package.bonus_nxc+v_first_bonus,
    p_currency_code,round(p_local_amount,2),btrim(p_sender_phone),
    btrim(p_transfer_reference),p_idempotency_key,p_request_hash
  ) RETURNING * INTO v_request;

  RETURN jsonb_build_object('ok',true,'duplicate',false,'request',jsonb_build_object(
    'id',v_request.id,'status',v_request.status,'packageId',v_request.package_id,
    'amountNxc',v_request.total_nxc,'priceUsd',v_request.price_usd,
    'currencyCode',v_request.currency_code,'localAmount',v_request.local_amount,
    'createdAt',v_request.created_at));
END;
$$;

CREATE OR REPLACE FUNCTION public.nox_get_recharge_requests(
  p_firebase_uid text,
  p_is_admin boolean DEFAULT false,
  p_limit integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user_id uuid; v_result jsonb; v_limit integer;
BEGIN
  IF p_firebase_uid IS NULL OR char_length(p_firebase_uid) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'invalid_firebase_uid' USING ERRCODE='22023';
  END IF;
  v_limit:=LEAST(GREATEST(COALESCE(p_limit,30),1),100);
  SELECT id INTO v_user_id FROM nox_core.users WHERE firebase_uid=p_firebase_uid AND status='active';
  IF NOT p_is_admin AND v_user_id IS NULL THEN RETURN '[]'::jsonb; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id',r.id,'uid',u.firebase_uid,'packageId',r.package_id,
    'amountNxc',r.total_nxc,'baseNxc',r.base_nxc,
    'packageBonusNxc',r.package_bonus_nxc,'firstRechargeBonusNxc',r.first_recharge_bonus_nxc,
    'priceUsd',r.price_usd,'currencyCode',r.currency_code,'localAmount',r.local_amount,
    'senderPhone',r.sender_phone,'transferReference',r.transfer_reference,
    'status',r.status,'reviewedBy',r.reviewed_by_firebase_uid,
    'reviewNote',r.admin_note,'createdAt',r.created_at,'reviewedAt',r.reviewed_at
  ) ORDER BY r.created_at DESC),'[]'::jsonb)
  INTO v_result
  FROM (
    SELECT * FROM nox_core.recharge_requests
    WHERE p_is_admin OR user_id=v_user_id
    ORDER BY created_at DESC LIMIT v_limit
  ) r JOIN nox_core.users u ON u.id=r.user_id;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.nox_review_recharge_request(
  p_request_id uuid,
  p_decision text,
  p_admin_firebase_uid text,
  p_admin_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_request nox_core.recharge_requests%ROWTYPE;
  v_wallet nox_core.wallets%ROWTYPE;
  v_tx_id uuid;
  v_first_bonus bigint := 0;
  v_credit_nxc bigint;
BEGIN
  IF p_request_id IS NULL OR p_decision NOT IN ('approve','reject')
     OR p_admin_firebase_uid IS NULL OR char_length(p_admin_firebase_uid) NOT BETWEEN 1 AND 128
     OR (p_admin_note IS NOT NULL AND char_length(p_admin_note)>500) THEN
    RAISE EXCEPTION 'invalid_recharge_review' USING ERRCODE='22023';
  END IF;
  SELECT * INTO STRICT v_request FROM nox_core.recharge_requests
   WHERE id=p_request_id FOR UPDATE;
  IF v_request.status<>'pending' THEN
    IF (p_decision='approve' AND v_request.status='approved')
       OR (p_decision='reject' AND v_request.status='rejected') THEN
      RETURN jsonb_strip_nulls(jsonb_build_object(
        'ok',true,'duplicate',true,'status',v_request.status,
        'requestId',v_request.id,
        'creditedNxc',CASE WHEN v_request.status='approved' THEN v_request.total_nxc ELSE NULL END,
        'firstRechargeBonusNxc',CASE WHEN v_request.status='approved' THEN v_request.first_recharge_bonus_nxc ELSE NULL END
      ));
    END IF;
    RAISE EXCEPTION 'recharge_already_reviewed' USING ERRCODE='23514';
  END IF;

  IF p_decision='approve' THEN
    IF NOT EXISTS (
      SELECT 1 FROM nox_core.users
      WHERE id=v_request.user_id AND status='active'
    ) THEN
      RAISE EXCEPTION 'recharge_user_not_active' USING ERRCODE='42501';
    END IF;
    SELECT * INTO STRICT v_wallet FROM nox_core.wallets
     WHERE user_id=v_request.user_id FOR UPDATE;
    -- Award the first-recharge bonus only at successful approval, so rejected or
    -- concurrent pending requests cannot consume or duplicate the one-time bonus.
    IF v_wallet.first_recharge_at IS NULL THEN
      v_first_bonus := v_request.base_nxc;
    END IF;
    v_credit_nxc := v_request.base_nxc + v_request.package_bonus_nxc + v_first_bonus;
    IF v_wallet.balance_nxc > 9223372036854775807-v_credit_nxc
       OR v_wallet.total_earned_nxc > 9223372036854775807-v_credit_nxc THEN
      RAISE EXCEPTION 'wallet_balance_overflow' USING ERRCODE='22003';
    END IF;
    INSERT INTO nox_core.wallet_transactions(
      user_id,type,amount_nxc,direction,reference_id,idempotency_key,note
    ) VALUES (
      v_request.user_id,'recharge',v_credit_nxc,'credit',v_request.id::text,
      'recharge:'||v_request.id::text,'Approved manual recharge '||v_request.package_id
    ) RETURNING id INTO v_tx_id;
    UPDATE nox_core.wallets SET
      balance_nxc=balance_nxc+v_credit_nxc,
      total_earned_nxc=total_earned_nxc+v_credit_nxc,
      first_recharge_at=COALESCE(first_recharge_at,now()),
      updated_at=now()
    WHERE user_id=v_request.user_id;
    UPDATE nox_core.recharge_requests SET status='approved',
      first_recharge_bonus_nxc=v_first_bonus,total_nxc=v_credit_nxc,
      reviewed_by_firebase_uid=p_admin_firebase_uid,
      admin_note=NULLIF(btrim(p_admin_note),''),reviewed_at=now(),credited_at=now()
    WHERE id=p_request_id;
    RETURN jsonb_build_object('ok',true,'duplicate',false,'status','approved',
      'requestId',p_request_id,'transactionId',v_tx_id,'creditedNxc',v_credit_nxc,
      'firstRechargeBonusNxc',v_first_bonus);
  END IF;

  UPDATE nox_core.recharge_requests SET status='rejected',
    reviewed_by_firebase_uid=p_admin_firebase_uid,
    admin_note=NULLIF(btrim(p_admin_note),''),reviewed_at=now()
  WHERE id=p_request_id;
  RETURN jsonb_build_object('ok',true,'duplicate',false,'status','rejected','requestId',p_request_id);
END;
$$;

REVOKE ALL ON FUNCTION public.nox_get_recharge_packages() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.nox_create_recharge_request(text,text,text,numeric,text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.nox_get_recharge_requests(text,boolean,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.nox_review_recharge_request(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nox_get_recharge_packages() TO service_role;
GRANT EXECUTE ON FUNCTION public.nox_create_recharge_request(text,text,text,numeric,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.nox_get_recharge_requests(text,boolean,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.nox_review_recharge_request(uuid,text,text,text) TO service_role;
