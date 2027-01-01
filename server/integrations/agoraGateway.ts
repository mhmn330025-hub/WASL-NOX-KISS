// Central Agora Pool & RTC Integration Readiness Helper (No Client Secrets Exposed)

export interface AgoraPoolReadiness {
  primaryConfigured: boolean;
  configuredClusterSlots: number;
  signingKeyConfigured: boolean;
  mode: 'agora_rtc_ready' | 'webrtc_fallback_only';
}

export function inspectAgoraEnvReadiness(
  env: Record<string, string | undefined> = process.env,
): AgoraPoolReadiness {
  let slots = 0;
  if ((env.AGORA_APP_ID || '').trim() && (env.AGORA_APP_CERTIFICATE || '').trim()) {
    slots += 1;
  }
  for (let i = 2; i <= 10; i++) {
    const id = (env[`AGORA_APP_ID_${i}`] || '').trim();
    const cert = (env[`AGORA_APP_CERTIFICATE_${i}`] || '').trim();
    if (id && cert) slots += 1;
  }

  return {
    primaryConfigured: slots > 0,
    configuredClusterSlots: slots,
    signingKeyConfigured: Boolean((env.SESSION_SIGNING_KEY || '').trim()),
    mode: slots > 0 ? 'agora_rtc_ready' : 'webrtc_fallback_only',
  };
}
