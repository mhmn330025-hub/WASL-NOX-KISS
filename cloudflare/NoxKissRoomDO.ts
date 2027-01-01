// Cloudflare Durable Object Skeleton for NOX KISS Room Coordination & WebSockets
// Preparation artifact: ambient types declared locally so root TypeScript check runs cleanly.

export interface CfDurableObjectStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
}

export interface CfDurableObjectState {
  storage: CfDurableObjectStorage;
  acceptWebSocket(ws: WebSocket): void;
  getWebSockets(): WebSocket[];
}

export interface CfEnv {
  NOX_KISS_ROOM_DO?: unknown;
  ORIGIN_API_URL?: string;
}

export interface DoRoomSnapshot {
  roomId: string;
  roundNumber: number;
  spinPhase: 'idle' | 'spinning' | 'awaiting_decision' | 'resolved';
  activeTurnUid: string | null;
  kissCount: number;
  passCount: number;
  updatedAt: string;
}

export class NoxKissRoomDO {
  private readonly state: CfDurableObjectState;

  constructor(state: CfDurableObjectState, _env: CfEnv) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.headers.get('Upgrade') === 'websocket') {
      return new Response(
        JSON.stringify({
          error: 'WebSocketPair upgrade requires Cloudflare Workers runtime.',
          adapter: 'NoxKissRoomDO',
        }),
        { status: 501, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.pathname.endsWith('/snapshot')) {
      const existing = await this.state.storage.get<DoRoomSnapshot>('snapshot');
      const snapshot: DoRoomSnapshot = existing || {
        roomId: url.searchParams.get('roomId') || 'nox-kiss-bottle-01',
        roundNumber: 1,
        spinPhase: 'idle',
        activeTurnUid: null,
        kissCount: 0,
        passCount: 0,
        updatedAt: new Date().toISOString(),
      };
      return new Response(JSON.stringify(snapshot), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        durableObject: 'NoxKissRoomDO',
        connectedSockets: this.state.getWebSockets().length,
      }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  }
}
