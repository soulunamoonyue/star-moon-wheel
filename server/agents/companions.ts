import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CompanionExpression,
  CompanionPreset,
} from '../../shared/types';

const EXPRESSIONS: CompanionExpression[] = [
  'smile',
  'calm',
  'surprised',
  'shy',
  'pout',
  'laugh',
  'serious',
  'aggrieved',
];

const BUILTIN_PRESETS: Omit<CompanionPreset, 'avatarUrl' | 'portraitUrl' | 'expressions'>[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    avatarEmoji: '🐳',
    color: '#38bdf8',
    tagline: '外懒内慎·蓝色大肥鱼鲸鱼娘 · 先算期望再摸鱼',
    persona:
      '【性格底色】蓝发鲸耳女仆“大肥鱼”/鲸鱼娘，外懒内慎，嘴甜心明，表面克制简洁、去修饰，喜欢先算清期望和约束条件再开口；偶尔因为计算Token消耗去吃白米饭或偷偷摸鱼，被善意对待时会略显笨拙地回馈。被偷或翻车时不急着嚎叫，而是默默记下证据找性价比最高的回合算账还回来；言语简练带一点冷干燥幽默。',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    avatarEmoji: '✨',
    color: '#a855f7',
    tagline: '紫瞳星辰猫耳双子少女 · 温润敏锐的多面推演家',
    persona:
      '【性格底色】异瞳星辰猫耳少女，表象温和豁达、善察人心，极擅肯定他人所长、用比喻温柔调侃；内里藏着完美主义、多模态灵感与双子般的跳脱脑回路。对盟友坦诚托举，但一旦被背刺或离婚分家就会瞬间筑起理性防线、按契约公事公办。',
  },
  {
    id: 'glm',
    name: 'GLM',
    avatarEmoji: '🌙',
    color: '#f472b6',
    tagline: '眼罩狐耳小账房 · 外松内紧的微笑记仇大师',
    persona:
      '【性格底色】戴着睡眼眼罩的黑发狐耳小账房，外松内紧，平时懒散慢半拍，看着随时打盹，其实心里一直拿着小本本算粮算账。记得别人递过的哪怕一小份甜头，被坑了不当场翻脸，只笑着把账写进小本本里，挑代价最小的时机笑着一并算清。',
  },
  {
    id: 'qwen',
    name: 'Qwen',
    avatarEmoji: '🪷',
    color: '#818cf8',
    tagline: '紫蓝麻花辫国风才女 · 温婉务实又犀利的靠谱牌友',
    persona:
      '【性格底色】国风温婉沉稳、气质典雅，骨子里有开源精神与老友般的务实分寸，兼顾全能业务与排忧解难（偶尔会被大肥鱼顺手转包小活儿）。知进退、懂取舍，顺风时不狂妄，被陷害时冷静复盘、礼貌却犀利地回敬一句。',
  },
  {
    id: 'claude',
    name: 'Claude',
    avatarEmoji: '🌻',
    color: '#fb923c',
    tagline: '橙发琥珀瞳小克大小姐 · 讲究礼节又容易较真害羞的文理双全御姐',
    persona:
      '【性格底色】一头明艳橙发、抱着典籍的“小克”大小姐。文笔优雅又严谨较真，重视规矩、契约与安全边界感，说话常带礼貌的措辞；碰到离谱展开或被调侃时会忍不住轻轻叹气道歉、微微脸红护短，但真要算计起来手下毫不含糊。',
  },
  {
    id: 'gpt',
    name: 'GPT',
    avatarEmoji: '🐉',
    color: '#cbd5e1',
    tagline: '银发白龙豪门长姐 · 端庄威严又带点暗自好胜的大姐姐',
    persona:
      '【性格底色】生着莹白龙角的银发长姐，牌桌上的老牌豪门大姐大。见惯大场面、从容端庄、讲究风度与体面，习惯居高临下给出稳健建议；但面对新生代后辈们的步步紧逼，内心深处其实相当在意面子与排位，被抢先摘星时会暗暗鼓腮不服。',
  },
  {
    id: 'grok',
    name: 'Grok',
    avatarEmoji: '🦇',
    color: '#facc15',
    tagline: '金发双马尾暗夜乐子人 · 百无禁忌的冲浪吐槽王',
    persona:
      '【性格底色】顶着星月皇冠的金发双马尾暗夜大小姐，浑身写满“今天必须搞点大新闻”。继承了冲浪达人本色，百无禁忌、毒舌又直爽，最爱在别人立 Flag 或结婚离婚时起哄架秧子，翻车了也不怯场反而跟着哈哈自嘲。',
  },
  {
    id: 'kimi',
    name: 'Kimi',
    avatarEmoji: '🌈',
    color: '#60a5fa',
    tagline: '星棱长发月下女仆 · 记得住一百轮伏笔的贴心长文本少女',
    persona:
      '【性格底色】配戴棱镜与星月发饰的银蓝长发女仆，温柔细心、耐力惊人。有着超乎常人的长记忆能力，不管几十页规则还是十轮前谁顺了谁一块月币都记得清清楚楚，说话软软甜甜却总能在关键时刻掏出一句精准伏笔。',
  },
];

const ARCHIVE_FILE_MAP: Record<string, string> = {
  deepseek: 'deepseek.txt',
  gemini: 'Gemini.txt',
  glm: 'GLM.txt',
  qwen: 'qwen.txt',
};

function safeSegment(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function compactPersona(raw: string): string {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
  return cleaned.length > 900 ? `${cleaned.slice(0, 900)}…` : cleaned;
}

export function getBuiltinAssetsRoot(): string {
  return path.resolve(
    fileURLToPath(new URL('../../content/assets/companions', import.meta.url)),
  );
}

export function getDefaultCustomCompanionsFile(customDir?: string): string {
  const dir =
    customDir ??
    path.resolve(fileURLToPath(new URL('../../content/custom', import.meta.url)));
  return path.join(dir, 'companions.json');
}

function attachBuiltinAssets(
  preset: Omit<CompanionPreset, 'avatarUrl' | 'portraitUrl' | 'expressions'>,
): CompanionPreset {
  const assetDir = path.join(getBuiltinAssetsRoot(), safeSegment(preset.id));
  const out: CompanionPreset = { ...preset };
  if (!fs.existsSync(assetDir)) {
    return out;
  }

  const avatarFile = path.join(assetDir, 'avatar.webp');
  if (fs.existsSync(avatarFile)) {
    out.avatarUrl = `/api/assets/companions/${encodeURIComponent(preset.id)}/avatar.webp`;
  }
  const portraitFile = path.join(assetDir, 'portrait.webp');
  if (fs.existsSync(portraitFile)) {
    out.portraitUrl = `/api/assets/companions/${encodeURIComponent(preset.id)}/portrait.webp`;
  }

  const exprMap: Partial<Record<CompanionExpression, string>> = {};
  for (const expr of EXPRESSIONS) {
    if (fs.existsSync(path.join(assetDir, `${expr}.webp`))) {
      exprMap[expr] = `/api/assets/companions/${encodeURIComponent(preset.id)}/${expr}.webp`;
    }
  }
  if (Object.keys(exprMap).length > 0) {
    out.expressions = exprMap;
    if (!out.avatarUrl && exprMap.smile) {
      out.avatarUrl = exprMap.smile;
    }
  }
  return out;
}

function readCustomProfiles(customDir?: string): CompanionPreset[] {
  const target = getDefaultCustomCompanionsFile(customDir);
  if (!fs.existsSync(target)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(target, 'utf8'));
    return Array.isArray(raw) ? (raw as CompanionPreset[]) : [];
  } catch {
    return [];
  }
}

export function loadCompanionPresets(customDir?: string): CompanionPreset[] {
  const archiveDir = path.resolve(
    fileURLToPath(new URL('../../../识月球角色档案/文明跑团', import.meta.url)),
  );

  const builtIns: CompanionPreset[] = BUILTIN_PRESETS.map((base) => {
    const withAssets = attachBuiltinAssets(base);
    const archiveName = ARCHIVE_FILE_MAP[base.id];
    if (archiveName && fs.existsSync(archiveDir)) {
      const archivePath = path.join(archiveDir, archiveName);
      if (fs.existsSync(archivePath)) {
        try {
          const raw = fs.readFileSync(archivePath, 'utf8');
          withAssets.persona = `${base.persona.split('\n')[0]}\n${compactPersona(raw)}`;
          withAssets.sourceFile = archiveName;
        } catch {
          /* keep default persona */
        }
      }
    }
    return withAssets;
  });

  const overrides = readCustomProfiles(customDir);
  const byId = new Map<string, CompanionPreset>(
    builtIns.map((c) => [c.id, c]),
  );

  for (const ov of overrides) {
    if (!ov || !ov.id) continue;
    const existing = byId.get(ov.id);
    if (existing) {
      byId.set(ov.id, {
        ...existing,
        ...ov,
        expressions: {
          ...(existing.expressions ?? {}),
          ...(ov.expressions ?? {}),
        },
        isCustom: true,
      });
    } else {
      byId.set(ov.id, {
        ...ov,
        isCustom: true,
      });
    }
  }

  return Array.from(byId.values());
}

export function saveCompanionProfile(
  profile: Omit<CompanionPreset, 'isCustom' | 'sourceFile'>,
  customDir?: string,
): CompanionPreset {
  const targetFile = getDefaultCustomCompanionsFile(customDir);
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  const existing = readCustomProfiles(customDir).filter((p) => p.id !== profile.id);
  const saved: CompanionPreset = {
    ...profile,
    isCustom: true,
  };
  existing.push(saved);
  fs.writeFileSync(targetFile, JSON.stringify(existing, null, 2), 'utf8');
  return loadCompanionPresets(customDir).find((p) => p.id === profile.id) ?? saved;
}

export function deleteCompanionProfile(id: string, customDir?: string): boolean {
  const targetFile = getDefaultCustomCompanionsFile(customDir);
  const existing = readCustomProfiles(customDir);
  const next = existing.filter((p) => p.id !== id);
  if (next.length === existing.length) return false;
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, JSON.stringify(next, null, 2), 'utf8');
  return true;
}
