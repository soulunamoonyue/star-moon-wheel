import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LocalWheelMemoryAdapter } from './adapter';

describe('LocalWheelMemoryAdapter', () => {
  let tempDir = '';

  afterAll(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('saves .json and .md diaries and exports SillyTavern Lorebook', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smw-mem-'));
    const adapter = new LocalWheelMemoryAdapter(tempDir);

    await adapter.saveEpisodeMemory({
      gameId: 'smw_test_01',
      companionId: 'deepseek',
      companionName: 'DeepSeek',
      playedAt: '2026-12-13T00:00:00.000Z',
      mode: 'star_rush',
      placement: 1,
      winnerName: 'DeepSeek',
      stars: 3,
      coins: 55,
      partnerNames: ['小月'],
      awards: ['👑 星月摘星王'],
      highlights: ['婚礼礼金收麻了'],
      diaryMarkdown: '今夜期望值拉满，还顺手收获一份星月婚约。',
    });

    const loaded = await adapter.loadCompanionMemories('deepseek', 10);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].gameId).toBe('smw_test_01');
    expect(loaded[0].diaryMarkdown).toContain('期望值拉满');

    const mdContent = await fs.readFile(
      path.join(tempDir, 'deepseek', 'smw_test_01.md'),
      'utf8',
    );
    expect(mdContent).toContain('# 星月转盘手记');
    expect(mdContent).toContain('婚礼礼金收麻了');

    const lorebook = await adapter.exportSillyTavernLorebook(
      'deepseek',
      'DeepSeek',
    );
    const entry = lorebook.entries['0'];
    expect(entry).toBeDefined();
    expect(entry.key).toContain('星月转盘');
    expect(entry.key).toContain('DeepSeek');
    expect(entry.content).toContain('今夜期望值拉满');
  });
});
