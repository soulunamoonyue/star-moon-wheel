import type {
  BanterMessage,
  BoardGraph,
  CompanionPreset,
  CompanionRuntimeConfig,
  EventDef,
  ItemDef,
  MapTemplate,
  PreRollAction,
  ProviderInput,
  ProviderPublicView,
  RoomMeta,
  RoomSnapshotResponse,
  RulesetConfig,
  RulesetPreset,
  TurnDecision,
  WheelMemoryRecord,
  SillyTavernLorebook,
  WsServerEvent,
} from '../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    ...init,
    headers: { ...headers, ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  const data = (text ? JSON.parse(text) : {}) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export interface CatalogResponse {
  mapTemplates: MapTemplate[];
  items: ItemDef[];
  events: EventDef[];
  presets: RulesetPreset[];
  companionPresets: CompanionPreset[];
  customItemIds?: string[];
  customEventIds?: string[];
  customMapIds?: string[];
}

export const api = {
  getCatalog: () => requestJson<CatalogResponse>('/api/catalog'),
  previewBoard: (mapTemplateId: string, nodeCount: number, seed = 2026) =>
    requestJson<{ board: BoardGraph }>('/api/board/preview', {
      method: 'POST',
      body: JSON.stringify({ mapTemplateId, nodeCount, seed }),
    }),
  listProviders: () =>
    requestJson<{ providers: ProviderPublicView[] }>('/api/providers'),
  saveProvider: (input: ProviderInput) =>
    requestJson<{ provider: ProviderPublicView }>('/api/providers', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateProvider: (id: string, input: ProviderInput) =>
    requestJson<{ provider: ProviderPublicView }>(
      `/api/providers/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      },
    ),
  deleteProvider: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/providers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  testProvider: (id: string, model?: string) =>
    requestJson<{ ok: boolean; latencyMs: number; sample?: string; error?: string }>(
      `/api/providers/${encodeURIComponent(id)}/test`,
      {
        method: 'POST',
        body: JSON.stringify({ model }),
      },
    ),
  listGames: () => requestJson<{ games: RoomMeta[] }>('/api/games'),
  createGame: (payload: {
    title: string;
    humanName: string;
    presetId: string;
    seed?: number;
    configOverrides?: Partial<RulesetConfig>;
    companions: CompanionRuntimeConfig[];
  }) =>
    requestJson<{ room: RoomSnapshotResponse }>('/api/games', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getGame: (id: string) =>
    requestJson<{ room: RoomSnapshotResponse }>(`/api/games/${encodeURIComponent(id)}`),
  deleteGame: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/games/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  submitAction: (id: string, decision: TurnDecision) =>
    requestJson<{ room: RoomSnapshotResponse }>(
      `/api/games/${encodeURIComponent(id)}/action`,
      {
        method: 'POST',
        body: JSON.stringify(decision),
      },
    ),
  submitPreAction: (id: string, action: PreRollAction) =>
    requestJson<{
      room: RoomSnapshotResponse;
      popup?: import('../shared/types').EventPopupPayload | null;
    }>(`/api/games/${encodeURIComponent(id)}/pre-action`, {
      method: 'POST',
      body: JSON.stringify(action),
    }),
  sendChat: (id: string, text: string, mentionPlayerIds?: string[]) =>
    requestJson<{ message: BanterMessage }>(
      `/api/games/${encodeURIComponent(id)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text, mentionPlayerIds }),
      },
    ),
  listMemories: (companionId?: string) =>
    requestJson<{ memories: WheelMemoryRecord[] }>(
      companionId
        ? `/api/memories?companionId=${encodeURIComponent(companionId)}`
        : '/api/memories',
    ),
  getLorebookUrl: (companionId: string) =>
    `/api/memories/${encodeURIComponent(companionId)}/lorebook`,
  exportLorebook: (companionId: string) =>
    requestJson<SillyTavernLorebook>(
      `/api/memories/${encodeURIComponent(companionId)}/lorebook`,
    ),
  generateGameMemories: (id: string) =>
    requestJson<{ diaries: WheelMemoryRecord[] }>(
      `/api/games/${encodeURIComponent(id)}/memories/generate`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
  validateContent: (kind: 'item' | 'event' | 'map', payload: unknown) =>
    requestJson<{ ok: boolean; errors?: string[]; data?: unknown }>(
      '/api/content/validate',
      {
        method: 'POST',
        body: JSON.stringify({ kind, payload }),
      },
    ),
  saveCustomItem: (payload: unknown) =>
    requestJson<{ item: ItemDef; customItemIds: string[] }>(
      '/api/content/items',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  saveCustomEvent: (payload: unknown) =>
    requestJson<{ event: EventDef; customEventIds: string[] }>(
      '/api/content/events',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  deleteCustomEntry: (kind: 'item' | 'event' | 'map', id: string) =>
    requestJson<{ ok: boolean }>(
      `/api/content/custom/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
  reloadContent: () =>
    requestJson<{
      ok: boolean;
      itemsCount: number;
      eventsCount: number;
      mapsCount: number;
    }>('/api/content/reload', { method: 'POST', body: JSON.stringify({}) }),
  uploadCompanionAsset: (filename: string, dataUrl: string) =>
    requestJson<{ url: string }>('/api/companions/assets/upload', {
      method: 'POST',
      body: JSON.stringify({ filename, dataUrl }),
    }),
  saveCompanionProfile: (profile: Omit<CompanionPreset, 'isCustom' | 'sourceFile'>) =>
    requestJson<{
      companion: CompanionPreset;
      companionPresets: CompanionPreset[];
    }>('/api/companions/profiles', {
      method: 'POST',
      body: JSON.stringify(profile),
    }),
  deleteCompanionProfile: (id: string) =>
    requestJson<{
      ok: boolean;
      companionPresets: CompanionPreset[];
    }>(`/api/companions/profiles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};

export function connectRoomSocket(
  gameId: string,
  onEvent: (ev: WsServerEvent) => void,
): () => void {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${window.location.host}/ws?gameId=${encodeURIComponent(gameId)}`;
  let closedByUser = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;

  const connect = () => {
    ws = new WebSocket(url);
    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.data)) as WsServerEvent;
        onEvent(parsed);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (!closedByUser) {
        reconnectTimer = window.setTimeout(connect, 1500);
      }
    };
  };

  connect();

  return () => {
    closedByUser = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    ws?.close();
  };
}
