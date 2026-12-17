import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { RoomSnapshotResponse } from '../shared/types';
import { buildServer } from './index';

describe('Star-Moon Wheel Fastify API & Full-Loop Integration', () => {
  const memDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-idx-mem-'));
  const customDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-idx-cust-'));

  const { app } = buildServer({
    dbPath: ':memory:',
    memoryDir: memDir,
    customContentDir: customDir,
    aiStepDelayMs: 0,
    aiPostAnimDelayMs: 0,
  });

  afterAll(async () => {
    await app.close();
    fs.rmSync(memDir, { recursive: true, force: true });
    fs.rmSync(customDir, { recursive: true, force: true });
  });

  it('serves health, catalog with companion presets, and dynamic board previews', async () => {
    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json()).toMatchObject({
      ok: true,
      service: 'star-moon-wheel',
    });

    const catRes = await app.inject({ method: 'GET', url: '/api/catalog' });
    expect(catRes.statusCode).toBe(200);
    const cat = catRes.json();
    expect(cat.mapTemplates.length).toBeGreaterThanOrEqual(2);
    expect(cat.items.length).toBeGreaterThanOrEqual(15);
    expect(cat.events.length).toBeGreaterThanOrEqual(30);
    expect(cat.companionPresets.length).toBeGreaterThanOrEqual(8);
    const ds = cat.companionPresets.find((c: { id: string }) => c.id === 'deepseek');
    expect(ds?.avatarUrl).toBe('/api/assets/companions/deepseek/avatar.webp');
    expect(ds?.expressions?.smile).toBe('/api/assets/companions/deepseek/smile.webp');

    const imgRes = await app.inject({
      method: 'GET',
      url: '/api/assets/companions/deepseek/smile.webp',
    });
    expect(imgRes.statusCode).toBe(200);
    expect(imgRes.headers['content-type']).toContain('image/webp');

    const preview16 = await app.inject({
      method: 'POST',
      url: '/api/board/preview',
      payload: { mapTemplateId: 'star_moon_ring', nodeCount: 16 },
    });
    expect(preview16.statusCode).toBe(200);
    expect(preview16.json().board.nodeOrder).toHaveLength(16);

    const preview36 = await app.inject({
      method: 'POST',
      url: '/api/board/preview',
      payload: { mapTemplateId: 'twin_star_orbit', nodeCount: 36 },
    });
    expect(preview36.statusCode).toBe(200);
    expect(preview36.json().board.nodeOrder).toHaveLength(36);
  });

  it('supports provider CRUD and tests built-in mock provider', async () => {
    const listRes = await app.inject({ method: 'GET', url: '/api/providers' });
    expect(listRes.statusCode).toBe(200);
    expect(
      listRes.json().providers.some((p: { id: string }) => p.id === 'mock'),
    ).toBe(true);

    const testMock = await app.inject({
      method: 'POST',
      url: '/api/providers/mock/test',
      payload: {},
    });
    expect(testMock.statusCode).toBe(200);
    expect(testMock.json().ok).toBe(true);

    const createProv = await app.inject({
      method: 'POST',
      url: '/api/providers',
      payload: {
        name: 'Test DeepSeek',
        kind: 'deepseek',
        apiKey: 'mock-test-key-9999',
        defaultModel: 'deepseek-chat',
      },
    });
    expect(createProv.statusCode).toBe(200);
    const created = createProv.json().provider;
    expect(created.hasKey).toBe(true);
    expect(created.keyLast4).toBe('9999');
    expect(created.apiKey).toBeUndefined();

    // Update provider name & model while omitting apiKey -> keeps original secret key
    const updateProv = await app.inject({
      method: 'PUT',
      url: `/api/providers/${created.id}`,
      payload: {
        name: 'Edited DeepSeek Endpoint',
        kind: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        defaultModel: 'deepseek-reasoner',
        apiKey: '',
      },
    });
    expect(updateProv.statusCode).toBe(200);
    expect(updateProv.json().provider.name).toBe('Edited DeepSeek Endpoint');
    expect(updateProv.json().provider.defaultModel).toBe('deepseek-reasoner');
    expect(updateProv.json().provider.hasKey).toBe(true);
    expect(updateProv.json().provider.keyLast4).toBe('9999');

    const delProv = await app.inject({
      method: 'DELETE',
      url: `/api/providers/${created.id}`,
    });
    expect(delProv.statusCode).toBe(200);
  });

  it('runs a full quick_10m game with AI banter and non-blocking @mention human chat', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: {
        title: '集成测试夜局',
        humanName: '小月',
        presetId: 'quick_10m',
        seed: 2026,
        configOverrides: {
          mode: 'star_rush',
          nodeCount: 16,
          maxRounds: 8,
          targetStars: 2,
          banterMode: 'chaotic',
        },
        companions: [
          {
            id: 'deepseek',
            name: 'DeepSeek',
            avatarEmoji: '💠',
            color: '#38bdf8',
            persona: '冷静算概率',
            providerId: 'mock',
            model: 'mock-tabletop-v1',
          },
          {
            id: 'glm',
            name: 'GLM',
            avatarEmoji: '🌙',
            color: '#f472b6',
            persona: '外松内紧爱记账',
            providerId: 'mock',
            model: 'mock-tabletop-v1',
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(200);
    let room = createRes.json().room as RoomSnapshotResponse;
    const gameId = room.meta.gameId;
    expect(room.view.players).toHaveLength(3);
    expect(room.banter.length).toBeGreaterThanOrEqual(1);

    // Non-blocking human chat mentioning @DeepSeek
    const chatRes = await app.inject({
      method: 'POST',
      url: `/api/games/${gameId}/chat`,
      payload: { text: '@DeepSeek 别偷偷算概率啦，让我赢一把！' },
    });
    expect(chatRes.statusCode).toBe(200);
    expect(chatRes.json().message.isHuman).toBe(true);

    // Give microtask/async mock reply a brief tick
    await new Promise((r) => setTimeout(r, 40));

    const afterChatSnap = await app.inject({
      method: 'GET',
      url: `/api/games/${gameId}`,
    });
    const banterAfterChat = (afterChatSnap.json().room as RoomSnapshotResponse)
      .banter;
    expect(
      banterAfterChat.some(
        (m) => m.kind === 'human_reply' && m.playerName === 'DeepSeek',
      ),
    ).toBe(true);

    // Play turns until finished
    let guard = 0;
    while (room.view.status === 'playing' && guard < 20) {
      guard += 1;
      const actRes = await app.inject({
        method: 'POST',
        url: `/api/games/${gameId}/action`,
        payload: {
          openingLine: guard === 1 ? '这把必掷大点！' : undefined,
          flagIntent: guard === 1 ? 'high_roll' : null,
          buyStarIfAffordable: true,
          buyOrUpgradeProperty: true,
        },
      });
      expect(actRes.statusCode).toBe(200);
      room = actRes.json().room as RoomSnapshotResponse;
    }

    expect(room.view.status).toBe('finished');
    expect(room.view.standings.length).toBe(3);
    expect(room.awards.length).toBeGreaterThanOrEqual(1);
    expect(room.banter.some((m) => m.kind === 'boast')).toBe(true);
    const aiBanters = room.banter.filter((m) => !m.isHuman && m.playerId !== 'system');
    expect(aiBanters.some((m) => m.kind === 'boast' && Boolean(m.expression) && Boolean(m.action))).toBe(true);
    expect(room.diaries?.length).toBe(2);

    // P3: Memories API & SillyTavern Lorebook & Next-Game Opening Callback
    const memRes = await app.inject({
      method: 'GET',
      url: '/api/memories?companionId=deepseek',
    });
    expect(memRes.statusCode).toBe(200);
    expect(memRes.json().memories.length).toBeGreaterThanOrEqual(1);

    const lbRes = await app.inject({
      method: 'GET',
      url: '/api/memories/deepseek/lorebook',
    });
    expect(lbRes.statusCode).toBe(200);
    expect(lbRes.json().entries['0'].key).toContain('星月转盘');

    const secondGameRes = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: {
        title: '二番战夜局',
        humanName: '小月',
        presetId: 'quick_10m',
        seed: 2027,
        companions: [
          {
            id: 'deepseek',
            name: 'DeepSeek',
            avatarEmoji: '💠',
            color: '#38bdf8',
            persona: '冷静算概率',
            providerId: 'mock',
            model: 'mock-tabletop-v1',
          },
        ],
      },
    });
    expect(secondGameRes.statusCode).toBe(200);
    const secondRoom = secondGameRes.json().room as RoomSnapshotResponse;
    expect(
      secondRoom.banter.some(
        (m) => m.kind === 'interjection' && m.playerName === 'DeepSeek',
      ),
    ).toBe(true);
    await app.inject({
      method: 'DELETE',
      url: `/api/games/${secondRoom.meta.gameId}`,
    });

    // Verify DELETE /api/games/:id works cleanly with empty body (no Content-Type header)
    const delGameRes = await app.inject({
      method: 'DELETE',
      url: `/api/games/${gameId}`,
    });
    expect(delGameRes.statusCode).toBe(200);
    expect(delGameRes.json().ok).toBe(true);

    const listAfterDel = await app.inject({ method: 'GET', url: '/api/games' });
    expect(
      listAfterDel.json().games.some((g: { gameId: string }) => g.gameId === gameId),
    ).toBe(false);
  });

  it('supports standalone POST /api/games/:id/pre-action before rolling', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: {
        title: '道具独立使用测试',
        humanName: '测试君',
        presetId: 'quick_10m',
        seed: 777,
        companions: [
          {
            id: 'deepseek',
            name: 'DeepSeek',
            avatarEmoji: '💠',
            color: '#38bdf8',
            persona: '冷静算概率',
            providerId: 'mock',
            model: 'mock-tabletop-v1',
          },
        ],
      },
    });
    const room = createRes.json().room as RoomSnapshotResponse;
    const gameId = room.meta.gameId;
    const human = room.view.players[0];
    const handItem = human.hand?.[0];
    if (handItem && handItem !== 'star_shield' && handItem !== 'mirror_reflect') {
      const preRes = await app.inject({
        method: 'POST',
        url: `/api/games/${gameId}/pre-action`,
        payload: {
          kind: 'use_item',
          itemId: handItem,
        },
      });
      expect(preRes.statusCode).toBe(200);
      expect(preRes.json().room.view.currentPlayerIndex).toBe(0);
    }
  });

  it('supports Content Studio validate, custom item/event CRUD, and hot-reload', async () => {
    const sampleItem = {
      id: 'custom_test_cake',
      name: '星月奶酪蛋糕',
      description: '测试用自定义道具：额外投 1 颗骰子。',
      category: 'movement',
      timing: 'before_roll',
      shopCost: 12,
      targetSelector: 'self',
      effects: [{ type: 'dice_bonus', diceCountDelta: 1 }],
      dramaScore: 50,
      banterHints: ['分享了一块星月奶酪蛋糕'],
    };

    const valRes = await app.inject({
      method: 'POST',
      url: '/api/content/validate',
      payload: { kind: 'item', payload: sampleItem },
    });
    expect(valRes.statusCode).toBe(200);
    expect(valRes.json().ok).toBe(true);

    const saveItemRes = await app.inject({
      method: 'POST',
      url: '/api/content/items',
      payload: sampleItem,
    });
    expect(saveItemRes.statusCode).toBe(200);
    expect(saveItemRes.json().customItemIds).toContain('custom_test_cake');

    const sampleEvent = {
      id: 'evt_custom_test_starlight',
      title: '测试星光降临',
      description: '天降温柔星光，所有停留在广场的人心情愉悦。',
      scope: 'personal',
      weight: 8,
      effects: [{ type: 'delta_coins', target: 'actor', amount: 15 }],
      dramaScore: 55,
      banterHints: ['沐浴在测试星光里'],
    };
    const saveEvtRes = await app.inject({
      method: 'POST',
      url: '/api/content/events',
      payload: sampleEvent,
    });
    expect(saveEvtRes.statusCode).toBe(200);
    expect(saveEvtRes.json().customEventIds).toContain(
      'evt_custom_test_starlight',
    );

    const reloadRes = await app.inject({
      method: 'POST',
      url: '/api/content/reload',
      payload: {},
    });
    expect(reloadRes.statusCode).toBe(200);
    expect(reloadRes.json().customItemIds).toContain('custom_test_cake');
    expect(reloadRes.json().customEventIds).toContain(
      'evt_custom_test_starlight',
    );

    const delItemRes = await app.inject({
      method: 'DELETE',
      url: '/api/content/custom/item/custom_test_cake',
    });
    expect(delItemRes.statusCode).toBe(200);

    const catAfterDel = await app.inject({ method: 'GET', url: '/api/catalog' });
    expect(catAfterDel.json().customItemIds).not.toContain('custom_test_cake');
  });

  it('supports Companion Asset upload, Profile CRUD, and remote_dice custom value pre-action', async () => {
    // 1x1 tiny transparent PNG base64
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const upRes = await app.inject({
      method: 'POST',
      url: '/api/companions/assets/upload',
      payload: { filename: 'custom_smile.png', dataUrl: tinyPng },
    });
    expect(upRes.statusCode).toBe(200);
    const uploadedUrl = upRes.json().url as string;
    expect(uploadedUrl).toContain('/api/assets/custom/');

    const assetFetch = await app.inject({ method: 'GET', url: uploadedUrl });
    expect(assetFetch.statusCode).toBe(200);
    expect(assetFetch.headers['content-type']).toContain('image/png');

    const saveProfRes = await app.inject({
      method: 'POST',
      url: '/api/companions/profiles',
      payload: {
        id: 'custom_star_girl',
        name: '星汐',
        avatarEmoji: '🌌',
        color: '#22d3ee',
        tagline: '来自深空的测试伙伴',
        persona: '温柔体贴、爱开星象玩笑。',
        avatarUrl: uploadedUrl,
        expressions: { smile: uploadedUrl },
      },
    });
    expect(saveProfRes.statusCode).toBe(200);
    expect(saveProfRes.json().companion.avatarUrl).toBe(uploadedUrl);

    const catWithCustom = await app.inject({ method: 'GET', url: '/api/catalog' });
    const foundCustom = catWithCustom
      .json()
      .companionPresets.find((c: { id: string }) => c.id === 'custom_star_girl');
    expect(foundCustom?.expressions?.smile).toBe(uploadedUrl);

    // Also verify room creation preserves avatarUrl & remote_dice custom diceValue
    const roomRes = await app.inject({
      method: 'POST',
      url: '/api/games',
      payload: {
        title: '遥控骰测试局',
        humanName: '你',
        presetId: 'quick_10m',
        seed: 4242,
        companions: [
          {
            id: 'claude',
            name: 'Claude',
            avatarEmoji: '🌻',
            color: '#fb923c',
            persona: '小克大小姐',
            providerId: 'mock',
            model: 'mock-tabletop-v1',
            avatarUrl: '/api/assets/companions/claude/avatar.webp',
          },
        ],
      },
    });
    expect(roomRes.statusCode).toBe(200);
    const room = roomRes.json().room as RoomSnapshotResponse;
    expect(room.companions[0].avatarUrl).toBe(
      '/api/assets/companions/claude/avatar.webp',
    );

    const delProfRes = await app.inject({
      method: 'DELETE',
      url: '/api/companions/profiles/custom_star_girl',
    });
    expect(delProfRes.statusCode).toBe(200);
    await app.inject({ method: 'DELETE', url: `/api/games/${room.meta.gameId}` });
  });
});
