// Cloudflare Worker Edge Gateway Entry Point (Preparation Only)
// Routes real-time NOX KISS rooms to Durable Objects and proxies REST calls to ORIGIN_API_URL.

import { NoxKissRoomDO, type CfEnv } from './NoxKissRoomDO';

export { NoxKissRoomDO };

interface DoStub {
  fetch(request: Request): Promise<Response>;
}

interface DoNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DoStub;
}

export default {
  async fetch(request: Request, env: CfEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/edge/health') {
      return new Response(
        JSON.stringify({
          ok: true,
          runtime: 'cloudflare-worker',
          durableObjectConfigured: Boolean(env.NOX_KISS_ROOM_DO),
          originConfigured: Boolean(env.ORIGIN_API_URL),
        }),
        { headers: { 'Content-Type': 'application/json' } },
      );
    }

    // Route room WebSocket / snapshot calls to deterministic Durable Object instance
    if (url.pathname.startsWith('/ws/kiss/') && env.NOX_KISS_ROOM_DO) {
      const roomId = url.pathname.replace('/ws/kiss/', '').split('/')[0] || 'default';
      const ns = env.NOX_KISS_ROOM_DO as DoNamespace;
      const stub = ns.get(ns.idFromName(roomId));
      return stub.fetch(request);
    }

    // Optional origin API proxy when deployed behind Cloudflare
    if (env.ORIGIN_API_URL && url.pathname.startsWith('/api/')) {
      const originTarget = new URL(url.pathname + url.search, env.ORIGIN_API_URL);
      return fetch(new Request(originTarget.toString(), request));
    }

    return new Response(
      JSON.stringify({
        error: 'Cloudflare Worker edge gateway ready; configure ORIGIN_API_URL or Durable Object routes.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  },
};
