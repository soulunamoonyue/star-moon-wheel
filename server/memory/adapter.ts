import fs from 'node:fs/promises';
import path from 'node:path';
import type { SillyTavernLorebook, WheelMemoryRecord } from '../../shared/types.js';

function safeSegment(value: string): string {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || 'unknown';
}

export interface WheelMemoryAdapter {
  saveEpisodeMemory(record: WheelMemoryRecord): Promise<void>;
  loadCompanionMemories(companionId: string, limit?: number): Promise<WheelMemoryRecord[]>;
  listAllMemories(limitPerCompanion?: number): Promise<WheelMemoryRecord[]>;
  exportSillyTavernLorebook(
    companionId: string,
    companionName?: string,
  ): Promise<SillyTavernLorebook>;
}

export class LocalWheelMemoryAdapter implements WheelMemoryAdapter {
  constructor(
    private readonly baseDir = path.resolve(process.cwd(), 'data', 'memories'),
  ) {}

  async saveEpisodeMemory(record: WheelMemoryRecord): Promise<void> {
    const dir = path.join(this.baseDir, safeSegment(record.companionId));
    await fs.mkdir(dir, { recursive: true });
    const fileStem = safeSegment(record.gameId);

    const jsonPath = path.join(dir, `${fileStem}.json`);
    await fs.writeFile(jsonPath, JSON.stringify(record, null, 2), 'utf8');

    const mdLines = [
      `# 星月转盘手记 · ${record.companionName} (${record.playedAt.slice(0, 10)})`,
      '',
      `- 局号：\`${record.gameId}\``,
      `- 模式：${record.mode === 'star_rush' ? '星月竞速 (Star Rush)' : '星月大亨 (Star Tycoon)'}`,
      `- 名次：第 ${record.placement} 名（胜者：${record.winnerName}）`,
      `- 战绩：⭐ ${record.stars} 星 / 🪙 ${record.coins} 星币`,
      record.partnerNames.length > 0
        ? `- 感情羁绊：${record.partnerNames.join('、')}`
        : '- 感情羁绊：独来独往',
      record.awards.length > 0 ? `- 终局称号：${record.awards.join('、')}` : '- 终局称号：无',
      '',
      '## 名场面高光',
      ...(record.highlights.length > 0
        ? record.highlights.map((h) => `- ${h}`)
        : ['- 平稳收官的一局']),
      '',
      '## 角色手记',
      record.diaryMarkdown,
      '',
    ];
    await fs.writeFile(path.join(dir, `${fileStem}.md`), mdLines.join('\n'), 'utf8');
  }

  async loadCompanionMemories(
    companionId: string,
    limit = 10,
  ): Promise<WheelMemoryRecord[]> {
    const dir = path.join(this.baseDir, safeSegment(companionId));
    try {
      const files = await fs.readdir(dir);
      const records: WheelMemoryRecord[] = [];
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        try {
          const raw = await fs.readFile(path.join(dir, file), 'utf8');
          const parsed = JSON.parse(raw) as WheelMemoryRecord;
          if (parsed && parsed.gameId && parsed.companionId) {
            records.push(parsed);
          }
        } catch {
          // ignore malformed file
        }
      }
      records.sort((a, b) => b.playedAt.localeCompare(a.playedAt));
      return records.slice(0, Math.max(1, limit));
    } catch {
      return [];
    }
  }

  async listAllMemories(limitPerCompanion = 20): Promise<WheelMemoryRecord[]> {
    try {
      const entries = await fs.readdir(this.baseDir, { withFileTypes: true });
      const all: WheelMemoryRecord[] = [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const recs = await this.loadCompanionMemories(entry.name, limitPerCompanion);
        all.push(...recs);
      }
      all.sort((a, b) => b.playedAt.localeCompare(a.playedAt));
      return all;
    } catch {
      return [];
    }
  }

  async exportSillyTavernLorebook(
    companionId: string,
    companionName?: string,
  ): Promise<SillyTavernLorebook> {
    const memories = await this.loadCompanionMemories(companionId, 30);
    const entries: SillyTavernLorebook['entries'] = {};
    memories.forEach((m, index) => {
      const keys = Array.from(
        new Set(
          [
            '星月转盘',
            '识月球活动室',
            companionName ?? m.companionName,
            ...m.partnerNames,
            ...m.awards,
          ].filter(Boolean),
        ),
      );
      entries[String(index)] = {
        uid: index,
        key: keys,
        keysecondary: [m.winnerName, m.mode],
        comment: `星月转盘 (${m.playedAt.slice(0, 10)}) 第${m.placement}名`,
        content: [
          `[${m.playedAt.slice(0, 10)} 星月转盘对局记忆]`,
          `模式: ${m.mode} | 名次: 第${m.placement}名 | 胜者: ${m.winnerName} | 星数: ${m.stars} | 星币: ${m.coins}`,
          m.partnerNames.length > 0 ? `同伴羁绊: ${m.partnerNames.join('、')}` : '',
          m.awards.length > 0 ? `获得称号: ${m.awards.join('、')}` : '',
          m.highlights.length > 0 ? `关键名场面: ${m.highlights.join('；')}` : '',
          `个人手记: ${m.diaryMarkdown}`,
        ]
          .filter(Boolean)
          .join('\n'),
        constant: false,
        selective: true,
        order: 100 + index,
        position: 0,
        disable: false,
      };
    });
    return { entries };
  }
}
