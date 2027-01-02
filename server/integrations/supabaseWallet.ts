/**
 * Server-only Supabase wallet adapter.
 * Callers must pass a Firebase UID obtained from a cryptographically verified ID token.
 * Never import this module into browser code or expose the service-role key.
 */
export interface SupabaseWalletConfig {
  url: string;
  serviceRoleKey: string;
}

export interface SupabaseWalletFetchOptions {
  fetcher?: typeof fetch;
}

export class SupabaseWalletHttpError extends Error {
  constructor(readonly status: number) {
    super(`Supabase wallet operation failed (${status})`);
    this.name = 'SupabaseWalletHttpError';
  }
}

export interface NoxWalletSnapshot {
  balanceNxc: number;
  totalEarnedNxc: number;
  totalSpentNxc: number;
  updatedAt: string;
}

function readConfig(env: Record<string, string | undefined> = process.env): SupabaseWalletConfig {
  const url = (env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceRoleKey) {
    throw new Error('Supabase wallet is not configured');
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Supabase URL is invalid');
  }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('Supabase wallet requires HTTPS');
  }
  return { url, serviceRoleKey };
}

async function callRpc<T>(
  name: string,
  args: Record<string, unknown>,
  env: Record<string, string | undefined> = process.env,
  options: SupabaseWalletFetchOptions = {},
): Promise<T> {
  const config = readConfig(env);
  const fetcher = options.fetcher ?? fetch;
  const response = await fetcher(`${config.url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    // Do not include provider response bodies: they may contain SQL or account details.
    throw new SupabaseWalletHttpError(response.status);
  }
  return await response.json() as T;
}

function validateUid(firebaseUid: string): void {
  if (typeof firebaseUid !== 'string' || firebaseUid.length < 1 || firebaseUid.length > 128) {
    throw new Error('Verified Firebase UID is invalid');
  }
}

export async function ensureNoxWelcomeWallet(
  verifiedFirebaseUid: string,
  env: Record<string, string | undefined> = process.env,
  options: SupabaseWalletFetchOptions = {},
): Promise<{ granted: boolean; status: 'granted' | 'already_granted'; amountNxc: number; balanceNxc: number }> {
  validateUid(verifiedFirebaseUid);
  const result = await callRpc<unknown>(
    'nox_ensure_welcome_wallet',
    { p_firebase_uid: verifiedFirebaseUid },
    env,
    options,
  );
  if (!result || typeof result !== 'object') throw new Error('Supabase returned an invalid welcome-grant response');
  const value = result as Record<string, unknown>;
  if (typeof value.granted !== 'boolean' ||
      !['granted', 'already_granted'].includes(String(value.status)) ||
      value.amountNxc !== 100 ||
      !Number.isSafeInteger(value.balanceNxc) ||
      (value.balanceNxc as number) < 100) {
    throw new Error('Supabase returned an invalid welcome-grant response');
  }
  return value as { granted: boolean; status: 'granted' | 'already_granted'; amountNxc: number; balanceNxc: number };
}

export async function getNoxWallet(
  verifiedFirebaseUid: string,
  env: Record<string, string | undefined> = process.env,
  options: SupabaseWalletFetchOptions = {},
): Promise<NoxWalletSnapshot | null> {
  validateUid(verifiedFirebaseUid);
  const result = await callRpc<unknown>(
    'nox_get_wallet',
    { p_firebase_uid: verifiedFirebaseUid },
    env,
    options,
  );
  if (result === null) return null;
  if (!result || typeof result !== 'object') throw new Error('Supabase returned an invalid wallet response');
  const value = result as Record<string, unknown>;
  if (!Number.isSafeInteger(value.balanceNxc) || (value.balanceNxc as number) < 0 ||
      !Number.isSafeInteger(value.totalEarnedNxc) || (value.totalEarnedNxc as number) < 0 ||
      !Number.isSafeInteger(value.totalSpentNxc) || (value.totalSpentNxc as number) < 0 ||
      typeof value.updatedAt !== 'string') {
    throw new Error('Supabase returned an invalid wallet response');
  }
  return {
    balanceNxc: value.balanceNxc as number,
    totalEarnedNxc: value.totalEarnedNxc as number,
    totalSpentNxc: value.totalSpentNxc as number,
    updatedAt: value.updatedAt,
  };
}

export type NoxWalletTransactionType =
  | 'welcome_bonus' | 'recharge' | 'gift_send' | 'gift_receive' | 'game_reward'
  | 'frame_purchase' | 'vip_purchase' | 'video_unlock' | 'store_purchase'
  | 'payout_reserve' | 'payout_refund' | 'admin_adjust';

export interface NoxWalletTransactionSnapshot {
  id: string;
  type: NoxWalletTransactionType;
  amountNxc: number;
  direction: 'credit' | 'debit';
  referenceId?: string | null;
  idempotencyKey: string;
  note?: string | null;
  createdAt: string;
}

export async function getNoxWalletTransactions(
  verifiedFirebaseUid: string,
  requestedLimit = 40,
  env: Record<string, string | undefined> = process.env,
  options: SupabaseWalletFetchOptions = {},
): Promise<NoxWalletTransactionSnapshot[]> {
  validateUid(verifiedFirebaseUid);
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
    throw new Error('Wallet transaction limit is invalid');
  }
  const result = await callRpc<unknown>(
    'nox_get_wallet_transactions',
    { p_firebase_uid: verifiedFirebaseUid, p_limit: requestedLimit },
    env,
    options,
  );
  if (!Array.isArray(result)) throw new Error('Supabase returned an invalid wallet transaction response');
  return result.map((row): NoxWalletTransactionSnapshot => {
    if (!row || typeof row !== 'object') throw new Error('Supabase returned an invalid wallet transaction');
    const value = row as Record<string, unknown>;
    const allowedTypes: readonly string[] = [
      'welcome_bonus', 'recharge', 'gift_send', 'gift_receive', 'game_reward',
      'frame_purchase', 'vip_purchase', 'video_unlock', 'store_purchase',
      'payout_reserve', 'payout_refund', 'admin_adjust',
    ];
    if (typeof value.id !== 'string' || typeof value.type !== 'string' || !allowedTypes.includes(value.type) ||
        !Number.isSafeInteger(value.amountNxc) || (value.amountNxc as number) <= 0 ||
        (value.direction !== 'credit' && value.direction !== 'debit') ||
        typeof value.idempotencyKey !== 'string' || typeof value.createdAt !== 'string' ||
        (value.referenceId !== undefined && value.referenceId !== null && typeof value.referenceId !== 'string') ||
        (value.note !== undefined && value.note !== null && typeof value.note !== 'string')) {
      throw new Error('Supabase returned an invalid wallet transaction');
    }
    return {
      id: value.id,
      type: value.type as NoxWalletTransactionType,
      amountNxc: value.amountNxc as number,
      direction: value.direction,
      referenceId: value.referenceId as string | null | undefined,
      idempotencyKey: value.idempotencyKey,
      note: value.note as string | null | undefined,
      createdAt: value.createdAt,
    };
  });
}


export interface NoxGiftTransferResult {
  ok: true;
  duplicate: boolean;
  transactionId: string;
  giftId: string;
  amountNxc: number;
  balanceNxc: number;
}

export async function sendNoxGift(
  verifiedSenderUid: string,
  input: {
    recipientUid: string;
    giftId: string;
    idempotencyKey: string;
    contextLabel: string;
    liveSessionId?: string;
  },
  env: Record<string, string | undefined> = process.env,
  options: SupabaseWalletFetchOptions = {},
): Promise<NoxGiftTransferResult> {
  validateUid(verifiedSenderUid);
  validateUid(input.recipientUid);
  if (verifiedSenderUid === input.recipientUid ||
      typeof input.giftId !== 'string' || input.giftId.length < 1 || input.giftId.length > 64 ||
      typeof input.idempotencyKey !== 'string' || input.idempotencyKey.length < 16 || input.idempotencyKey.length > 128 ||
      typeof input.contextLabel !== 'string' || input.contextLabel.length > 80 ||
      (input.liveSessionId !== undefined && (typeof input.liveSessionId !== 'string' || input.liveSessionId.length > 128))) {
    throw new Error('Gift request is invalid');
  }
  const { createHash } = await import('node:crypto');
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([verifiedSenderUid, input.recipientUid, input.giftId, input.contextLabel, input.liveSessionId ?? null]))
    .digest('hex');
  const result = await callRpc<unknown>(
    'nox_send_gift',
    {
      p_sender_uid: verifiedSenderUid,
      p_recipient_uid: input.recipientUid,
      p_gift_id: input.giftId,
      p_idempotency_key: input.idempotencyKey,
      p_context_label: input.contextLabel,
      p_live_session_id: input.liveSessionId ?? null,
      p_request_fingerprint: fingerprint,
    },
    env,
    options,
  );
  if (!result || typeof result !== 'object') throw new Error('Supabase returned an invalid gift response');
  const value = result as Record<string, unknown>;
  if (value.ok !== true || typeof value.duplicate !== 'boolean' ||
      typeof value.transactionId !== 'string' || value.giftId !== input.giftId ||
      !Number.isSafeInteger(value.amountNxc) || (value.amountNxc as number) <= 0 ||
      !Number.isSafeInteger(value.balanceNxc) || (value.balanceNxc as number) < 0) {
    throw new Error('Supabase returned an invalid gift response');
  }
  return value as unknown as NoxGiftTransferResult;
}


export interface NoxGiftCatalogItem {
  id: string;
  name: string;
  priceNxc: number;
  xpValue: number;
  iconKey: string;
  effectStyle: string;
  active: true;
  updatedAt: string;
}

export async function getNoxGiftCatalog(
  env: Record<string, string | undefined> = process.env,
  options: SupabaseWalletFetchOptions = {},
): Promise<NoxGiftCatalogItem[]> {
  const result = await callRpc<unknown>('nox_get_gift_catalog', {}, env, options);
  if (!Array.isArray(result)) throw new Error('Supabase returned an invalid gift catalog');
  return result.map((row): NoxGiftCatalogItem => {
    if (!row || typeof row !== 'object') throw new Error('Supabase returned an invalid gift catalog item');
    const value = row as Record<string, unknown>;
    if (typeof value.id !== 'string' || value.id.length < 1 || value.id.length > 64 ||
        typeof value.name !== 'string' || value.name.trim().length < 1 || value.name.length > 80 ||
        !Number.isSafeInteger(value.priceNxc) || (value.priceNxc as number) <= 0 ||
        !Number.isSafeInteger(value.xpValue) || (value.xpValue as number) < 0 ||
        typeof value.iconKey !== 'string' || typeof value.effectStyle !== 'string' ||
        value.active !== true || typeof value.updatedAt !== 'string') {
      throw new Error('Supabase returned an invalid gift catalog item');
    }
    return {
      id: value.id, name: value.name, priceNxc: value.priceNxc as number,
      xpValue: value.xpValue as number, iconKey: value.iconKey,
      effectStyle: value.effectStyle, active: true, updatedAt: value.updatedAt,
    };
  });
}


export interface NoxRechargePackage {
  id: string; title: string; priceUsd: number; baseNxc: number;
  bonusPercent: number; bonusNxc: number; totalNxc: number;
}
export interface NoxRechargeRequestSnapshot {
  id: string; uid: string; packageId: string; amountNxc: number; baseNxc: number;
  packageBonusNxc: number; firstRechargeBonusNxc: number; priceUsd: number;
  currencyCode: string; localAmount: number; senderPhone: string;
  transferReference: string; status: 'pending'|'approved'|'rejected';
  reviewedBy?: string|null; reviewNote?: string|null; createdAt: string; reviewedAt?: string|null;
}
function validRechargePackage(value: unknown): NoxRechargePackage {
  if (!value || typeof value !== 'object') throw new Error('Invalid recharge package');
  const p=value as Record<string,unknown>;
  if (typeof p.id!=='string' || typeof p.title!=='string' ||
      !Number.isFinite(p.priceUsd) || (p.priceUsd as number)<=0 ||
      !Number.isSafeInteger(p.baseNxc) || (p.baseNxc as number)<=0 ||
      !Number.isFinite(p.bonusPercent) || (p.bonusPercent as number)<0 ||
      !Number.isSafeInteger(p.bonusNxc) || (p.bonusNxc as number)<0 ||
      !Number.isSafeInteger(p.totalNxc) || (p.totalNxc as number)!==(p.baseNxc as number)+(p.bonusNxc as number)) {
    throw new Error('Supabase returned an invalid recharge package');
  }
  return p as unknown as NoxRechargePackage;
}
export async function getNoxRechargePackages(
  env: Record<string,string|undefined>=process.env, options: SupabaseWalletFetchOptions={}
): Promise<NoxRechargePackage[]> {
  const result=await callRpc<unknown>('nox_get_recharge_packages',{},env,options);
  if(!Array.isArray(result)) throw new Error('Invalid recharge package response');
  return result.map(validRechargePackage);
}
export async function createNoxRechargeRequest(
  verifiedFirebaseUid:string,
  input:{packageId:string;currencyCode:string;localAmount:number;senderPhone:string;transferReference:string;idempotencyKey:string},
  env:Record<string,string|undefined>=process.env, options:SupabaseWalletFetchOptions={}
):Promise<{ok:true;duplicate:boolean;request:Record<string,unknown>}> {
  validateUid(verifiedFirebaseUid);
  if(typeof input.packageId!=='string'||input.packageId.length>40||
     !/^[A-Z]{3}$/.test(input.currencyCode)||
     !Number.isFinite(input.localAmount)||input.localAmount<=0||input.localAmount>1e9||
     typeof input.senderPhone!=='string'||input.senderPhone.trim().length<7||input.senderPhone.length>24||
     typeof input.transferReference!=='string'||input.transferReference.trim().length<4||input.transferReference.length>120||
     typeof input.idempotencyKey!=='string'||input.idempotencyKey.length<16||input.idempotencyKey.length>128) {
    throw new Error('Recharge request is invalid');
  }
  const {createHash}=await import('node:crypto');
  const hash=createHash('sha256').update(JSON.stringify([
    verifiedFirebaseUid,input.packageId,input.currencyCode,input.localAmount,
    input.senderPhone.trim(),input.transferReference.trim()
  ])).digest('hex');
  const result=await callRpc<unknown>('nox_create_recharge_request',{
    p_firebase_uid:verifiedFirebaseUid,p_package_id:input.packageId,
    p_currency_code:input.currencyCode,p_local_amount:input.localAmount,
    p_sender_phone:input.senderPhone.trim(),p_transfer_reference:input.transferReference.trim(),
    p_idempotency_key:input.idempotencyKey,p_request_hash:hash
  },env,options);
  if(!result||typeof result!=='object') throw new Error('Invalid recharge request response');
  const value=result as Record<string,unknown>;
  if(value.ok!==true||typeof value.duplicate!=='boolean'||!value.request||typeof value.request!=='object')
    throw new Error('Invalid recharge request response');
  return value as {ok:true;duplicate:boolean;request:Record<string,unknown>};
}
export async function getNoxRechargeRequests(
  verifiedFirebaseUid:string,isAdmin:boolean,limit=30,
  env:Record<string,string|undefined>=process.env,options:SupabaseWalletFetchOptions={}
):Promise<NoxRechargeRequestSnapshot[]> {
  validateUid(verifiedFirebaseUid);
  if(!Number.isInteger(limit)||limit<1||limit>100) throw new Error('Invalid recharge request limit');
  const result=await callRpc<unknown>('nox_get_recharge_requests',{
    p_firebase_uid:verifiedFirebaseUid,p_is_admin:isAdmin,p_limit:limit
  },env,options);
  if(!Array.isArray(result)) throw new Error('Invalid recharge requests response');
  return result.map((row):NoxRechargeRequestSnapshot=>{
    if(!row||typeof row!=='object') throw new Error('Invalid recharge request row');
    const v=row as Record<string,unknown>;
    if(typeof v.id!=='string'||typeof v.uid!=='string'||typeof v.packageId!=='string'||
       !Number.isSafeInteger(v.amountNxc)||!Number.isSafeInteger(v.baseNxc)||
       !Number.isSafeInteger(v.packageBonusNxc)||!Number.isSafeInteger(v.firstRechargeBonusNxc)||
       typeof v.priceUsd!=='number'||typeof v.currencyCode!=='string'||
       typeof v.localAmount!=='number'||typeof v.senderPhone!=='string'||
       typeof v.transferReference!=='string'||!['pending','approved','rejected'].includes(String(v.status))||
       typeof v.createdAt!=='string') throw new Error('Invalid recharge request row');
    return v as unknown as NoxRechargeRequestSnapshot;
  });
}
export async function reviewNoxRechargeRequest(
  requestId:string,decision:'approve'|'reject',verifiedAdminFirebaseUid:string,note?:string,
  env:Record<string,string|undefined>=process.env,options:SupabaseWalletFetchOptions={}
):Promise<{ok:true;duplicate:boolean;status:'approved'|'rejected';requestId:string;creditedNxc?:number;firstRechargeBonusNxc?:number}> {
  validateUid(verifiedAdminFirebaseUid);
  if(!/^[0-9a-f-]{36}$/i.test(requestId)||(note!==undefined&&note.length>500))
    throw new Error('Recharge review is invalid');
  const result=await callRpc<unknown>('nox_review_recharge_request',{
    p_request_id:requestId,p_decision:decision,p_admin_firebase_uid:verifiedAdminFirebaseUid,p_admin_note:note??null
  },env,options);
  if(!result||typeof result!=='object') throw new Error('Invalid recharge review response');
  const v=result as Record<string,unknown>;
  if(v.ok!==true||typeof v.duplicate!=='boolean'||v.requestId!==requestId||
     (v.status!=='approved'&&v.status!=='rejected')||
     (v.creditedNxc!==undefined&&(!Number.isSafeInteger(v.creditedNxc)||(v.creditedNxc as number)<0))||
     (v.firstRechargeBonusNxc!==undefined&&(!Number.isSafeInteger(v.firstRechargeBonusNxc)||(v.firstRechargeBonusNxc as number)<0)))
    throw new Error('Invalid recharge review response');
  return v as {ok:true;duplicate:boolean;status:'approved'|'rejected';requestId:string;creditedNxc?:number;firstRechargeBonusNxc?:number};
}

export interface NoxPaymentSettings {
  method: 'vodafone_cash';
  destinationNumber: string;
  instructions: string;
  updatedAt: string;
}

function validNoxPaymentSettings(value: unknown): NoxPaymentSettings {
  if (!value || typeof value !== 'object') throw new Error('Invalid payment settings response');
  const v = value as Record<string, unknown>;
  if (v.method !== 'vodafone_cash' || typeof v.destinationNumber !== 'string' ||
      typeof v.instructions !== 'string' || typeof v.updatedAt !== 'string' ||
      v.destinationNumber.length > 30 || v.instructions.length > 600) {
    throw new Error('Supabase returned invalid payment settings');
  }
  return v as unknown as NoxPaymentSettings;
}

export async function getNoxPaymentSettings(
  env: Record<string, string | undefined> = process.env,
  options: SupabaseWalletFetchOptions = {},
): Promise<NoxPaymentSettings> {
  const result = await callRpc<unknown>('nox_get_payment_settings', {}, env, options);
  return validNoxPaymentSettings(result);
}

export async function setNoxPaymentSettings(
  adminFirebaseUid: string,
  destinationNumber: string,
  instructions?: string,
  env: Record<string, string | undefined> = process.env,
  options: SupabaseWalletFetchOptions = {},
): Promise<NoxPaymentSettings> {
  if (!adminFirebaseUid.trim() || adminFirebaseUid.length > 128 ||
      typeof destinationNumber !== 'string' || destinationNumber.length > 30 ||
      (destinationNumber.trim() !== '' && !/^[0-9+() -]{8,30}$/.test(destinationNumber.trim())) ||
      (instructions !== undefined && (typeof instructions !== 'string' || instructions.length > 600))) {
    throw new Error('Payment settings are invalid');
  }
  const result = await callRpc<unknown>('nox_admin_set_payment_settings', {
    p_admin_firebase_uid: adminFirebaseUid,
    p_destination_number: destinationNumber.trim(),
    p_instructions: instructions ?? null,
  }, env, options);
  return validNoxPaymentSettings(result);
}
