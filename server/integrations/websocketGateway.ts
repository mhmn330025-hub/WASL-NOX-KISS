// WebSocket Gateway Integration Contract & External Pub/Sub Adapter (Preparation Only)

export interface WebSocketGatewayConfig {
  mode: 'single_node_ws' | 'cloudflare_durable_objects' | 'redis_pubsub';
  wsPath: string;
  publicWsUrl: string | null;
  redisPubSubConfigured: boolean;
  heartbeatIntervalMs: number;
  maxPayloadBytes: number;
}

export const NOX_WS_CHANNELS = {
  AUTH_IDENTIFY: 'auth:identify',
  KISS_JOIN: 'kiss:join',
  KISS_LEAVE: 'kiss:leave',
  KISS_ACTION: 'kiss:action',
  KISS_MEDIA_TOGGLE: 'kiss:media_toggle',
  KISS_PRIVATE_DM: 'kiss:private_dm',
  CHAT_SUBSCRIBE: 'chat:subscribe',
  CHAT_TYPING: 'chat:typing',
  CHAT_MESSAGE: 'chat:message',
  CHAT_CALL_INVITE: 'chat:call_invite',
  CHAT_CALL_ACCEPT: 'chat:call_accept',
  CHAT_CALL_REJECT: 'chat:call_reject',
  CHAT_CALL_END: 'chat:call_end',
  LIVE_JOIN: 'live:join',
  LIVE_GIFT_BURST: 'live:gift_burst',
} as const;

export function getWebSocketGatewayConfig(
  env: Record<string, string | undefined> = process.env,
): WebSocketGatewayConfig {
  const cfConfigured = Boolean((env.CLOUDFLARE_ACCOUNT_ID || '').trim());
  const redisUrl = (env.REDIS_PUBSUB_URL || '').trim();

  const mode = cfConfigured
    ? 'cloudflare_durable_objects'
    : redisUrl
      ? 'redis_pubsub'
      : 'single_node_ws';

  return {
    mode,
    wsPath: '/ws',
    publicWsUrl: (env.WS_PUBLIC_URL || '').trim() || null,
    redisPubSubConfigured: Boolean(redisUrl),
    heartbeatIntervalMs: Math.max(5000, Number(env.WS_HEARTBEAT_MS) || 30000),
    maxPayloadBytes: 64 * 1024,
  };
}
