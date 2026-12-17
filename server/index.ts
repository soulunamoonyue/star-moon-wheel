import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import { z } from 'zod';
import {
  CompanionProfileInputSchema,
  ContentValidateBodySchema,
  CreateRoomBodySchema,
  HumanActionBodySchema,
  HumanChatBodySchema,
  PreRollActionBodySchema,
  ProviderInputSchema,
} from '../shared/schemas';
import {
  deleteCompanionProfile,
  getBuiltinAssetsRoot,
  loadCompanionPresets,
  saveCompanionProfile,
} from './agents/companions';
import { initGlobalProxyFromEnv, testProvider } from './agents/providers';
import { composeBoard } from './engine/board-composer';
import { ContentRegistry, getDefaultRegistry } from './engine/content-registry';
import { createRngCursor } from './engine/rng';
import { RoomManager, type RoomManagerOptions } from './game/room-manager';
import { RoomStore, toPublicProvider } from './game/store';
import { LocalWheelMemoryAdapter } from './memory/adapter';

export interface BuildServerOptions extends RoomManagerOptions {
  dbPath?: string;
  memoryDir?: string;
  customContentDir?: string;
}

const BoardPreviewSchema = z.object({
  mapTemplateId: z.string().min(1),
  nodeCount: z.number().int().min(8).max(64),
  seed: z.number().int().optional().default(2026),
});

export function buildServer(options: BuildServerOptions = {}) {
  const app = Fastify({ logger: false, bodyLimit: 10 * 1024 * 1024 });
  const store = new RoomStore(options.dbPath);
  const registry =
    options.registry ??
    (options.customContentDir
      ? (() => {
          const r = new ContentRegistry(options.customContentDir);
          r.loadFromDir();
          return r;
        })()
      : getDefaultRegistry());
  const memoryAdapter =
    options.memoryAdapter ?? new LocalWheelMemoryAdapter(options.memoryDir);
  const manager = new RoomManager(store, {
    aiStepDelayMs: options.aiStepDelayMs,
    aiPostAnimDelayMs: options.aiPostAnimDelayMs,
    registry,
    memoryAdapter,
  });

  app.register(cors, { origin: true });
  app.register(websocket);

  app.addHook('onClose', async () => {
    store.close();
  });

  app.get('/api/health', async () => ({
    ok: true,
    service: 'star-moon-wheel',
    time: new Date().toISOString(),
  }));

  app.get('/api/catalog', async () => {
    const customIds = registry.listCustomIds();
    return {
      mapTemplates: registry.listMapTemplates(),
      items: registry.listItems(),
      events: registry.listEvents(),
      presets: registry.listPresets(),
      companionPresets: loadCompanionPresets(registry.getResolvedCustomDir()),
      customItemIds: customIds.itemIds,
      customEventIds: customIds.eventIds,
      customMapIds: customIds.mapIds,
    };
  });

  app.post('/api/board/preview', async (req, reply) => {
    const parsed = BoardPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    try {
      const tpl = registry.getMapTemplate(parsed.data.mapTemplateId);
      const board = composeBoard(
        tpl,
        parsed.data.nodeCount,
        createRngCursor(parsed.data.seed),
      );
      return { board };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // ---------------- Providers ----------------

  app.get('/api/providers', async () => ({
    providers: store.listProvidersPublic(),
  }));

  app.post('/api/providers', async (req, reply) => {
    const parsed = ProviderInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    const saved = store.upsertProvider(parsed.data);
    return { provider: toPublicProvider(saved) };
  });

  app.put('/api/providers/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>)
        : {};
    const parsed = ProviderInputSchema.safeParse({ ...body, id });
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    const saved = store.upsertProvider(parsed.data);
    return { provider: toPublicProvider(saved) };
  });

  app.delete('/api/providers/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = store.deleteProvider(id);
    if (!ok) {
      return reply.code(404).send({ error: 'Provider not found or protected' });
    }
    return { ok: true };
  });

  app.post('/api/providers/:id/test', async (req, reply) => {
    const { id } = req.params as { id: string };
    const provider = store.getProvider(id);
    if (!provider) {
      return reply.code(404).send({ error: 'Provider not found' });
    }
    const modelOverride =
      req.body && typeof req.body === 'object' && 'model' in req.body
        ? String((req.body as { model?: string }).model || '')
        : undefined;
    return testProvider(provider, modelOverride || undefined);
  });

  // ---------------- Games & Rooms ----------------

  app.get('/api/games', async () => ({
    games: store.listRooms(),
  }));

  app.post('/api/games', async (req, reply) => {
    const parsed = CreateRoomBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    try {
      const created = manager.createRoom(parsed.data);
      await manager.hydrateOpeningCallbacks(created.meta.gameId);
      const snapshot = manager.buildSnapshot(created.meta.gameId) ?? created;
      return { room: snapshot };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get('/api/games/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const snap = manager.buildSnapshot(id);
    if (!snap) {
      return reply.code(404).send({ error: 'Room not found' });
    }
    return { room: snap };
  });

  app.delete('/api/games/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = manager.deleteRoom(id);
    if (!ok) {
      return reply.code(404).send({ error: 'Room not found' });
    }
    return { ok: true };
  });

  app.post('/api/games/:id/pre-action', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = PreRollActionBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    try {
      const result = await manager.submitHumanPreAction(id, parsed.data);
      return result;
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/games/:id/action', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = HumanActionBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    try {
      const room = await manager.submitHumanAction(id, parsed.data);
      return { room };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/games/:id/chat', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = HumanChatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    try {
      const message = manager.submitHumanChat(
        id,
        parsed.data.text,
        parsed.data.mentionPlayerIds,
      );
      return { message };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // ---------------- Memories & Lorebook ----------------

  app.get('/api/memories', async (req) => {
    const { companionId } = req.query as { companionId?: string };
    const memories = companionId
      ? await memoryAdapter.loadCompanionMemories(companionId, 50)
      : await memoryAdapter.listAllMemories(30);
    return { memories };
  });

  app.get('/api/memories/:companionId/lorebook', async (req, reply) => {
    const { companionId } = req.params as { companionId: string };
    const preset = loadCompanionPresets(registry.getResolvedCustomDir()).find(
      (c) => c.id === companionId,
    );
    const lorebook = await memoryAdapter.exportSillyTavernLorebook(
      companionId,
      preset?.name,
    );
    reply.header(
      'Content-Disposition',
      `attachment; filename="star-moon-wheel-${companionId}-lorebook.json"`,
    );
    return lorebook;
  });

  app.post('/api/games/:id/memories/generate', async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      const diaries = await manager.ensureEndgameDiaries(id, true);
      return { diaries };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // ---------------- Content Studio ----------------

  app.post('/api/content/validate', async (req, reply) => {
    const parsed = ContentValidateBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, errors: [parsed.error.message] });
    }
    return registry.validateRaw(parsed.data.kind, parsed.data.payload);
  });

  app.post('/api/content/items', async (req, reply) => {
    try {
      const item = registry.saveCustomItem(req.body);
      return {
        item,
        customItemIds: registry.listCustomIds().itemIds,
      };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/content/events', async (req, reply) => {
    try {
      const event = registry.saveCustomEvent(req.body);
      return {
        event,
        customEventIds: registry.listCustomIds().eventIds,
      };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.delete('/api/content/custom/:kind/:id', async (req, reply) => {
    const { kind, id } = req.params as { kind: string; id: string };
    if (kind !== 'item' && kind !== 'event' && kind !== 'map') {
      return reply.code(400).send({ error: `Unsupported kind: ${kind}` });
    }
    try {
      const ok = registry.deleteCustomEntry(kind, id);
      if (!ok) {
        return reply.code(404).send({ error: 'Custom entry not found' });
      }
      return { ok: true, customIds: registry.listCustomIds() };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/content/reload', async () => {
    const summary = registry.reload();
    return { ok: true, ...summary };
  });

  // ---------------- Companion Visual Assets & Profiles ----------------

  const MIME_BY_EXT: Record<string, string> = {
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
  };

  app.get('/api/assets/companions/:companionId/:filename', async (req, reply) => {
    const { companionId, filename } = req.params as {
      companionId: string;
      filename: string;
    };
    const safeComp = companionId.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeFile = path.basename(filename);
    const ext = path.extname(safeFile).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!safeComp || !safeFile || !mime) {
      return reply.code(400).send({ error: 'Invalid asset path' });
    }
    const root = getBuiltinAssetsRoot();
    const filePath = path.resolve(root, safeComp, safeFile);
    if (!filePath.startsWith(root) || !fs.existsSync(filePath)) {
      return reply.code(404).send({ error: 'Asset not found' });
    }
    reply.type(mime);
    return fs.createReadStream(filePath);
  });

  app.get('/api/assets/custom/:filename', async (req, reply) => {
    const { filename } = req.params as { filename: string };
    const safeFile = path.basename(filename);
    const ext = path.extname(safeFile).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!safeFile || !mime) {
      return reply.code(400).send({ error: 'Invalid custom asset' });
    }
    const uploadsDir = path.resolve(registry.getResolvedCustomDir(), 'uploads');
    const filePath = path.resolve(uploadsDir, safeFile);
    if (!filePath.startsWith(uploadsDir) || !fs.existsSync(filePath)) {
      return reply.code(404).send({ error: 'Custom asset not found' });
    }
    reply.type(mime);
    return fs.createReadStream(filePath);
  });

  app.post('/api/companions/assets/upload', async (req, reply) => {
    const parsed = z
      .object({
        filename: z.string().min(1).max(120),
        dataUrl: z.string().min(20),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(
      parsed.data.dataUrl.trim(),
    );
    if (!match) {
      return reply.code(400).send({
        error: '仅支持 PNG/JPG/WebP/GIF Base64 图片上传',
      });
    }
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const buf = Buffer.from(match[2], 'base64');
    if (buf.byteLength > 6 * 1024 * 1024) {
      return reply.code(400).send({ error: '单张图片体积不能超过 6MB' });
    }
    const uploadsDir = path.resolve(registry.getResolvedCustomDir(), 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    const stem = path
      .basename(parsed.data.filename, path.extname(parsed.data.filename))
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 32) || 'art';
    const outName = `${stem}_${randomUUID().slice(0, 8)}.${ext}`;
    fs.writeFileSync(path.join(uploadsDir, outName), buf);
    return { url: `/api/assets/custom/${encodeURIComponent(outName)}` };
  });

  app.post('/api/companions/profiles', async (req, reply) => {
    const parsed = CompanionProfileInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.message });
    }
    const customDir = registry.getResolvedCustomDir();
    const companion = saveCompanionProfile(parsed.data, customDir);
    return {
      companion,
      companionPresets: loadCompanionPresets(customDir),
    };
  });

  app.delete('/api/companions/profiles/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const customDir = registry.getResolvedCustomDir();
    const ok = deleteCompanionProfile(id, customDir);
    if (!ok) {
      return reply.code(404).send({ error: 'No custom override or profile found' });
    }
    return {
      ok: true,
      companionPresets: loadCompanionPresets(customDir),
    };
  });

  // ---------------- WebSocket ----------------

  app.register(async (wsScope) => {
    wsScope.get('/ws', { websocket: true }, (socket, req) => {
      const url = new URL(req.url ?? '/ws', 'http://127.0.0.1');
      const gameId = url.searchParams.get('gameId') ?? '';
      if (!gameId) {
        socket.close();
        return;
      }

      const unsub = manager.subscribe(gameId, (ev) => {
        try {
          socket.send(JSON.stringify(ev));
        } catch {
          /* ignore closed socket */
        }
      });

      const snap = manager.buildSnapshot(gameId);
      if (snap) {
        try {
          socket.send(JSON.stringify({ type: 'snapshot', data: snap }));
        } catch {
          /* ignore */
        }
      }

      socket.on('close', () => {
        unsub();
      });
    });
  });

  return { app, store, manager, registry, memoryAdapter };
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  initGlobalProxyFromEnv();
  const port = Number(process.env.PORT ?? 3720);
  const host = process.env.HOST ?? '127.0.0.1';
  const { app } = buildServer();
  app.listen({ port, host }).then(() => {
    console.log(`🌙 星月转盘服务端已启动：http://${host}:${port}`);
  });
}
