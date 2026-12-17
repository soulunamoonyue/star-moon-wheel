import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import type {
  BanterMessage,
  GameState,
  ProviderConfig,
  ProviderInput,
  ProviderPublicView,
  RoomMeta,
  CompanionRuntimeConfig,
  WheelMemoryRecord,
} from '../../shared/types';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

export interface PersistedRoom {
  meta: RoomMeta;
  state: GameState;
  companions: CompanionRuntimeConfig[];
  banter: BanterMessage[];
  diaries?: WheelMemoryRecord[];
}

export function toPublicProvider(p: ProviderConfig): ProviderPublicView {
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    baseUrl: p.baseUrl,
    defaultModel: p.defaultModel,
    proxyUrl: p.proxyUrl ?? '',
    reasoningEffort: p.reasoningEffort ?? 'default',
    hasKey: Boolean(p.apiKey),
    keyLast4: p.apiKey.length >= 4 ? p.apiKey.slice(-4) : '',
    createdAt: p.createdAt,
  };
}

export class RoomStore {
  private db: DatabaseSyncType;

  constructor(dbPath?: string) {
    const resolved =
      dbPath ?? path.resolve(process.cwd(), 'data', 'star-moon-wheel.db');
    if (resolved !== ':memory:') {
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
    }
    this.db = new DatabaseSync(resolved);
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        base_url TEXT NOT NULL DEFAULT '',
        api_key TEXT NOT NULL DEFAULT '',
        default_model TEXT NOT NULL,
        proxy_url TEXT NOT NULL DEFAULT '',
        reasoning_effort TEXT NOT NULL DEFAULT 'default',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS games (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        round INTEGER NOT NULL,
        max_rounds INTEGER NOT NULL,
        node_count INTEGER NOT NULL,
        meta_json TEXT NOT NULL,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const mockRow = this.db
      .prepare('SELECT id FROM providers WHERE id = ?')
      .get('mock') as { id: string } | undefined;

    if (!mockRow) {
      this.db
        .prepare(
          `INSERT INTO providers (id, name, kind, base_url, api_key, default_model, proxy_url, reasoning_effort, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'mock',
          '内置离线 Mock（免 Key 畅玩）',
          'mock',
          '',
          '',
          'mock-tabletop-v1',
          '',
          'default',
          new Date().toISOString(),
        );
    }
  }

  close(): void {
    this.db.close();
  }

  listProvidersPublic(): ProviderPublicView[] {
    const rows = this.db
      .prepare('SELECT * FROM providers ORDER BY created_at ASC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => toPublicProvider(this.rowToProvider(r)));
  }

  getProvider(id: string): ProviderConfig | null {
    const row = this.db
      .prepare('SELECT * FROM providers WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.rowToProvider(row) : null;
  }

  upsertProvider(input: ProviderInput): ProviderConfig {
    const id = input.id?.trim() || `prov_${randomUUID().slice(0, 8)}`;
    const existing = this.getProvider(id);
    const apiKey =
      input.apiKey && input.apiKey.trim().length > 0
        ? input.apiKey.trim()
        : existing?.apiKey ?? '';
    const createdAt = existing?.createdAt ?? new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO providers (id, name, kind, base_url, api_key, default_model, proxy_url, reasoning_effort, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           kind = excluded.kind,
           base_url = excluded.base_url,
           api_key = excluded.api_key,
           default_model = excluded.default_model,
           proxy_url = excluded.proxy_url,
           reasoning_effort = excluded.reasoning_effort`,
      )
      .run(
        id,
        input.name.trim(),
        input.kind,
        (input.baseUrl ?? '').trim(),
        apiKey,
        input.defaultModel.trim(),
        (input.proxyUrl ?? '').trim(),
        input.reasoningEffort ?? 'default',
        createdAt,
      );

    return this.getProvider(id)!;
  }

  deleteProvider(id: string): boolean {
    if (id === 'mock') return false;
    const res = this.db.prepare('DELETE FROM providers WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  saveRoom(room: PersistedRoom): void {
    const now = new Date().toISOString();
    room.meta.updatedAt = now;
    room.meta.round = room.state.round;
    room.meta.status = room.state.status;

    this.db
      .prepare(
        `INSERT INTO games (id, title, mode, status, round, max_rounds, node_count, meta_json, state_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           mode = excluded.mode,
           status = excluded.status,
           round = excluded.round,
           max_rounds = excluded.max_rounds,
           node_count = excluded.node_count,
           meta_json = excluded.meta_json,
           state_json = excluded.state_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        room.meta.gameId,
        room.meta.title,
        room.meta.mode,
        room.meta.status,
        room.meta.round,
        room.meta.maxRounds,
        room.meta.nodeCount,
        JSON.stringify(room.meta),
        JSON.stringify({
          state: room.state,
          companions: room.companions,
          banter: room.banter,
          diaries: room.diaries ?? [],
        }),
        room.meta.createdAt,
        now,
      );
  }

  loadRoom(gameId: string): PersistedRoom | null {
    const row = this.db
      .prepare('SELECT meta_json, state_json FROM games WHERE id = ?')
      .get(gameId) as { meta_json: string; state_json: string } | undefined;
    if (!row) return null;
    const meta = JSON.parse(row.meta_json) as RoomMeta;
    const body = JSON.parse(row.state_json) as {
      state: GameState;
      companions: CompanionRuntimeConfig[];
      banter: BanterMessage[];
      diaries?: WheelMemoryRecord[];
    };
    return {
      meta,
      state: body.state,
      companions: body.companions,
      banter: body.banter,
      diaries: body.diaries ?? [],
    };
  }

  listRooms(): RoomMeta[] {
    const rows = this.db
      .prepare('SELECT meta_json FROM games ORDER BY updated_at DESC')
      .all() as { meta_json: string }[];
    return rows.map((r) => JSON.parse(r.meta_json) as RoomMeta);
  }

  deleteRoom(gameId: string): boolean {
    const res = this.db.prepare('DELETE FROM games WHERE id = ?').run(gameId);
    return Number(res.changes) > 0;
  }

  private rowToProvider(row: Record<string, unknown>): ProviderConfig {
    return {
      id: String(row.id),
      name: String(row.name),
      kind: row.kind as ProviderConfig['kind'],
      baseUrl: String(row.base_url ?? ''),
      apiKey: String(row.api_key ?? ''),
      defaultModel: String(row.default_model ?? ''),
      proxyUrl: String(row.proxy_url ?? ''),
      reasoningEffort: (row.reasoning_effort ?? 'default') as ProviderConfig['reasoningEffort'],
      createdAt: String(row.created_at),
    };
  }
}
