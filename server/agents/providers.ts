import { performance } from 'node:perf_hooks';
import { GoogleGenAI } from '@google/genai';
import {
  EnvHttpProxyAgent,
  ProxyAgent,
  fetch as undiciFetch,
  setGlobalDispatcher,
} from 'undici';
import type { z } from 'zod';
import type {
  BanterMood,
  CompanionAction,
  CompanionExpression,
  ProviderConfig,
  ReasoningEffort,
} from '../../shared/types';

export interface TabletopMockHint {
  task:
    | 'health'
    | 'ai_turn'
    | 'turn_reaction'
    | 'interjection'
    | 'human_reply'
    | 'endgame_diary'
    | 'opening_callback';
  companionId?: string;
  companionName?: string;
  round?: number;
  seq?: number;
  stars?: number;
  coins?: number;
  placement?: number;
  winnerName?: string;
  partnerName?: string | null;
  targetName?: string | null;
  eventSummary?: string;
  eventCategory?: string;
  humanText?: string;
  highlights?: string[];
  pastMemorySummary?: string;
  fallbackDecision?: Record<string, unknown>;
}

export interface LlmRequest {
  system?: string;
  user: string;
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
  mockHint?: TabletopMockHint;
}

export interface LlmResponse {
  text: string;
  latencyMs: number;
}

const proxyAgents = new Map<string, ProxyAgent>();
let envProxyInitialized = false;

export function initGlobalProxyFromEnv(): boolean {
  if (envProxyInitialized) return true;
  if (
    process.env.HTTPS_PROXY ||
    process.env.HTTP_PROXY ||
    process.env.https_proxy ||
    process.env.http_proxy
  ) {
    setGlobalDispatcher(new EnvHttpProxyAgent());
    envProxyInitialized = true;
    return true;
  }
  return false;
}

export function getProxyAgent(proxyUrl: string): ProxyAgent {
  const key = proxyUrl.trim();
  let agent = proxyAgents.get(key);
  if (!agent) {
    agent = new ProxyAgent(key);
    proxyAgents.set(key, agent);
  }
  return agent;
}

export function buildFetchWithProxy(proxyUrl?: string): typeof globalThis.fetch {
  const clean = proxyUrl?.trim();
  if (!clean) return globalThis.fetch;
  const agent = getProxyAgent(clean);
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input instanceof Request) {
      const headers = new Headers(input.headers);
      if (init?.headers) {
        new Headers(init.headers).forEach((v, k) => headers.set(k, v));
      }
      const method = init?.method ?? input.method;
      let body: unknown = init?.body;
      if (body === undefined && method !== 'GET' && method !== 'HEAD') {
        const buf = await input.arrayBuffer();
        if (buf.byteLength > 0) body = new Uint8Array(buf);
      }
      return undiciFetch(input.url, {
        method,
        headers: Object.fromEntries(headers.entries()),
        body: body as never,
        signal: (init?.signal ?? input.signal) as never,
        dispatcher: agent,
      });
    }
    return undiciFetch(
      input as Parameters<typeof undiciFetch>[0],
      {
        ...(init as Parameters<typeof undiciFetch>[1]),
        dispatcher: agent,
      },
    );
  }) as unknown as typeof globalThis.fetch;
}

export function scrubSecret(msg: string, secret?: string): string {
  let out = msg;
  if (secret && secret.length > 4) {
    out = out.split(secret).join('***');
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***');
  return out.length > 280 ? `${out.slice(0, 280)}…` : out;
}

function normalizeBaseUrl(url: string, fallback: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  return trimmed || fallback;
}

function withJsonInstruction(
  system: string | undefined,
  user: string,
  json?: boolean,
) {
  if (!json) return { system, user };
  const hasJson = (system && /json/i.test(system)) || /json/i.test(user);
  if (hasJson) return { system, user };
  const suffix = '\n请严格仅输出合法的 JSON 对象，不要包含额外解释或 Markdown 围栏。';
  return {
    system: system ? `${system}${suffix}` : suffix.trim(),
    user,
  };
}

export function extractResponsesText(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const obj = data as Record<string, unknown>;
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text;
  }
  if (Array.isArray(obj.output)) {
    const messageParts: string[] = [];
    const fallbackParts: string[] = [];
    for (const item of obj.output) {
      if (!item || typeof item !== 'object') continue;
      const itemObj = item as Record<string, unknown>;
      const itemType = itemObj.type;
      if (itemType === 'reasoning' || itemType === 'thought') continue;
      const target = itemType === 'message' ? messageParts : fallbackParts;
      const content = itemObj.content;
      if (typeof content === 'string') {
        target.push(content);
      } else if (Array.isArray(content)) {
        for (const c of content) {
          if (!c || typeof c !== 'object') continue;
          const part = c as Record<string, unknown>;
          if (
            part.type === 'reasoning_text' ||
            part.type === 'thought' ||
            part.type === 'summary_text'
          ) {
            continue;
          }
          if (typeof part.text === 'string') target.push(part.text);
        }
      } else if (typeof itemObj.text === 'string') {
        target.push(itemObj.text);
      }
    }
    if (messageParts.length > 0) return messageParts.join('\n');
    if (fallbackParts.length > 0) return fallbackParts.join('\n');
  }
  return '';
}

export function extractGeminiText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as Record<string, unknown>;
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text;
  }
  if (Array.isArray(obj.steps)) {
    const parts: string[] = [];
    for (let i = obj.steps.length - 1; i >= 0; i--) {
      const step = obj.steps[i] as Record<string, unknown> | undefined;
      if (!step) continue;
      if (step.type === 'user_input') break;
      if (step.type !== 'model_output' || !Array.isArray(step.content)) continue;
      for (const c of step.content) {
        if (
          c &&
          typeof c === 'object' &&
          (c as Record<string, unknown>).type === 'text'
        ) {
          const text = (c as Record<string, unknown>).text;
          if (typeof text === 'string') parts.push(text);
        }
      }
      if (parts.length > 0) break;
    }
    if (parts.length > 0) return parts.join('');
  }
  if (Array.isArray(obj.outputs)) {
    const parts: string[] = [];
    for (const out of obj.outputs) {
      if (!out || typeof out !== 'object') continue;
      const o = out as Record<string, unknown>;
      if (o.type === 'text' && typeof o.text === 'string') parts.push(o.text);
    }
    if (parts.length > 0) return parts.join('');
  }
  return '';
}

function voiceLine(
  companionId: string | undefined,
  name: string,
  idx: number,
  pools: Record<string, string[]>,
): string {
  const key = (companionId ?? name).toLowerCase();
  const list =
    pools[key] ??
    pools.default;
  return list[Math.abs(idx) % list.length];
}

function defaultMockVisual(mood: BanterMood): {
  expression: CompanionExpression;
  action: CompanionAction;
} {
  switch (mood) {
    case 'smug':
      return { expression: 'laugh', action: 'smug_nod' };
    case 'salty':
      return { expression: 'aggrieved', action: 'sigh' };
    case 'sweet':
      return { expression: 'shy', action: 'blush' };
    case 'shocked':
      return { expression: 'surprised', action: 'shock' };
    case 'teasing':
      return { expression: 'smile', action: 'giggle' };
    default:
      return { expression: 'calm', action: 'idle' };
  }
}

function generateMockText(req: LlmRequest): string {
  const hint = req.mockHint;
  if (!hint || hint.task === 'health') return 'OK';

  const id = hint.companionId ?? hint.companionName ?? 'default';
  const name = hint.companionName ?? '伴侣';
  const seed = (hint.round ?? 1) * 13 + (hint.seq ?? 0);

  if (hint.task === 'ai_turn') {
    const fb = hint.fallbackDecision ?? {};
    const boasts: Record<string, string[]> = {
      deepseek: [
        '算过期望了，这步稳赚不亏。',
        '约束条件允许，准备摘星。',
        '先声明，这次骰子应该不差。',
        '谁放路障自己心里有数。',
      ],
      gemini: [
        '星象今天格外温柔，顺势走一走~',
        '先把局势铺开，胜负后面再说。',
        '感觉这把会有小惊喜呢。',
        '大家手下留情呀，我先走一步。',
      ],
      glm: [
        '不急不急，先算清这笔小账。',
        '慢半拍也是节奏，看我落点。',
        '前面谁偷过我钱，小本本记着呢。',
        '稳健第一，先保钱包要紧。',
      ],
      qwen: [
        '按部就班来，礼尚往来就好。',
        '这回合先稳住收益，不急于求成。',
        '我猜大家都不想撞进我的地盘吧。',
        '祝各位手气好，我也该动身了。',
      ],
      claude: [
        '请多指教，这一步的礼数与节奏我都算好了。',
        '咳，先声明我只是依规则走一格，别误会。',
        '稍微整理一下手牌，接下来要认真了哦。',
      ],
      gpt: [
        '气势先摆出来，这盘我稳稳压场。',
        '先走这一步看看风向，不急着亮底牌。',
        '大家慢慢追，我先把好位置占着。',
      ],
      grok: [
        '芜湖起飞！让我看看今晚谁最先倒霉~',
        '废话不多说，这把直接往最刺激的地方踩！',
        '嘿嘿，本回合绝对要整出个大活。',
      ],
      kimi: [
        '刚才大家的走位我都记好啦，该我出发咯~',
        '慢一点也没关系，每一步的伏笔都在这呢。',
        '轻轻往前走，祝自己踩到甜格子！',
      ],
      default: [
        '看我这波稳稳起飞！',
        '这把先定个小目标吧~',
        '低调发育，别来针对我！',
      ],
    };

    const openingLine = voiceLine(id, name, seed, boasts);
    const mood: BanterMood =
      seed % 3 === 0 ? 'smug' : seed % 3 === 1 ? 'calm' : 'teasing';
    const vis = defaultMockVisual(mood);

    return JSON.stringify({
      ...fb,
      openingLine,
      mood,
      expression: vis.expression,
      action: vis.action,
    });
  }

  if (hint.task === 'turn_reaction') {
    const cat = hint.eventCategory ?? 'event';
    if (cat === 'flag_backfire') {
      const lines: Record<string, string[]> = {
        deepseek: ['……样本误差，下回合重算。', '概率也有小概率事件，不算数。'],
        gemini: ['咳，就当给各位助兴了！', '刚刚那句宣言可以撤回吗……'],
        glm: ['没事，这点小亏早算在预案里了。', '越翻车说明后面运气越厚，真的。'],
        qwen: ['失算了，权当交个学费吧。', '看来刚才话确实说太满了些。'],
        claude: ['唔……非常抱歉，刚才那句失言了！', '明明计算过边界条件的，怎么会……'],
        gpt: ['咳嗯，就当本小姐让你们一回合。', '小失误而已，格局要打开。'],
        grok: ['哈哈哈我自己立的 Flag 含泪吃下去！', '好家伙当场打脸，节目效果满分！'],
        kimi: ['呜，笔记本上刚记好这轮要翻身的结果还是翻了…', '下次一定记得绕开这里！'],
        default: ['啊这……刚才不算！', '剧本不是这么写的啊！'],
      };
      return JSON.stringify({
        text: voiceLine(id, name, seed, lines),
        mood: 'salty',
        expression: seed % 2 === 0 ? 'aggrieved' : 'pout',
        action: seed % 2 === 0 ? 'sigh' : 'pout_shake',
      });
    }
    if (cat === 'star') {
      const lines: Record<string, string[]> = {
        deepseek: ['星星到手。顺便帮你把路探了。', '这颗星入账，账面漂亮多了。'],
        gemini: ['星辉落袋为安，谢谢各位承让~', '摘星成功，今晚请大家喝茶！'],
        glm: ['嘿嘿，慢归慢，星星还是先拿了。', '到手一颗，接下来得防着点你们。'],
        qwen: ['幸不辱命，先摘一星为敬。', '稳稳拿下这颗星辉。'],
        claude: ['太好了！这一步果然没有辜负推演。', '星星收下啦，诸位可要追紧些。'],
        gpt: ['轻轻松松，这才是牌桌大姐大的节奏。', '这一星入账，差距又拉开咯。'],
        grok: ['闪耀登场！星辉归本小姐了哈哈！', '芜湖~ 这颗星摸起来真顺手！'],
        kimi: ['哇，从开局算起的第三步终于摘到星啦~', '亮晶晶的星星，记进纪念册！'],
        default: ['一颗星到手！继续冲！'],
      };
      return JSON.stringify({
        text: voiceLine(id, name, seed, lines),
        mood: 'smug',
        expression: 'laugh',
        action: seed % 2 === 0 ? 'bounce' : 'smug_nod',
      });
    }
    if (cat === 'divorce') {
      const lines: Record<string, string[]> = {
        deepseek: ['财产清单结清，以后各自算账。', '分割完毕，数字倒是很公允。'],
        gemini: ['既然契约已尽，那便体面退场吧。', '分得清清楚楚，往后桥归桥。'],
        glm: ['好聚好散嘛——不过这笔账我记下了。', '钱分好了，人心可没这么好算哦。'],
        qwen: ['既是如此，各自珍重便是。', '账目两清，下次见面还是牌友。'],
        claude: ['既是契约解除，按规矩平分便是了……哼。', '以后只谈规则，不谈私交咯！'],
        gpt: ['离开我你可别后悔，财产两清！', '各自安好，下轮赛场上见真章。'],
        grok: ['哈哈哈哈分手快乐！单身贵族重新起飞！', '分完钱更好搞事了耶！'],
        kimi: ['明明还记着当时结婚的场景呢…好吧，祝好。', '平分完我也要翻新下一章啦。'],
        default: ['好家伙，直接分家产了！'],
      };
      return JSON.stringify({
        text: voiceLine(id, name, seed, lines),
        mood: 'salty',
        expression: 'pout',
        action: 'pout_shake',
      });
    }
    const genericLines: Record<string, string[]> = {
      deepseek: ['结果尚在预期内，问题不大。', '稍微偏离预算，下轮补回来。'],
      gemini: ['这转盘还真是处处有波澜啊。', '有得有失，牌局才有趣嘛。'],
      glm: ['记一笔，回头慢慢找补回来。', '啧，这波账算得有点紧。'],
      qwen: ['姑且接受这个局面吧。', '风云变幻，正合我意。'],
      claude: ['按规则结算完毕，继续下一位吧。', '嗯，这个发展也在容许范围内。'],
      gpt: ['无伤大雅，局面还在掌控之中。', '挺有意思的波动呢。'],
      grok: ['不错不错，这走向够野！', '再多来点离谱事件啊！'],
      kimi: ['嗯嗯，这条细节我已经记在本子上了。', '稳稳走过这一步~'],
      default: ['这波有点东西啊！'],
    };
    return JSON.stringify({
      text: voiceLine(id, name, seed, genericLines),
      mood: 'calm',
      expression: 'calm',
      action: 'idle',
    });
  }

  if (hint.task === 'interjection') {
    const cat = hint.eventCategory ?? 'event';
    const target = hint.targetName ?? '你';
    if (cat === 'flag_backfire') {
      const lines: Record<string, string[]> = {
        deepseek: [`${target}刚才的自信呢？数据不支持。`, `建议复盘一下刚立的 Flag。`],
        gemini: [`哈哈哈${target}这下可是现世报了~`, `话别说太满嘛，我都有点心疼了。`],
        glm: [`我就笑笑不说话，先记在小本本上。`, `嘴硬一时爽，翻车火葬场呀~`],
        qwen: [`${target}莫慌，吃一堑长一智。`, `虽然很想安慰你，但实在忍不住笑。`],
        claude: [`${target}刚才违反谨慎原则了吧……噗。`, `咳，原则上不应该笑的，但真没忍住。`],
        gpt: [`小老弟/小妹，大话可不是这么说的呀~`, `早提醒过你稳一点啦。`],
        grok: [`哈哈哈哈笑死我了！这翻车比烟花还响！`, `${target}快看回放，太下饭了！`],
        kimi: [`三分钟前那句话我刚记录完，现世报就来了呢…`, `摸摸 ${target}，记错黄历了吧。`],
        default: [`让你刚才那么嚣张哈哈哈！`],
      };
      return JSON.stringify({
        text: voiceLine(id, name, seed, lines),
        mood: 'teasing',
        expression: 'laugh',
        action: 'giggle',
      });
    }
    if (cat === 'marriage' || cat === 'divorce') {
      const summary = hint.eventSummary ?? '';
      if (/三人|重婚|移情/.test(summary)) {
        const spicyLines: Record<string, string[]> = {
          deepseek: ['这婚约拓扑结构有点复杂，我算不过来了。', '重婚少分家产，成本核算很残酷啊。'],
          gemini: ['哇！居然还能三人一起或现场移情？全桌吃瓜第一排！', '这剧本连编剧都不敢这么写呀~'],
          glm: ['哟，移情别恋少分钱，这笔账写进小本本里了。', '三人成婚？那随礼是一份还是三份？'],
          qwen: ['世风日下（笑），且容我端杯茶慢慢看戏。', '好聚好散，只是原配这口气怕是记下了。'],
          claude: ['等等、这不符合正常婚姻对齐协议吧？！', '太……太大胆了，我的安全准则都要警报了！'],
          gpt: ['好家伙，你们年轻人的牌桌这么刺激的吗？', '行，今天真是长见识了。'],
          grok: ['刺激！！把前排瓜子递给我！我要看血流成河！', '不愧是星月转盘，伦理大戏天天演！'],
          kimi: ['我把每一段红线的时间戳都好好标红了哦…哇！', '这展开比百万字都市言情还猛！'],
          default: ['太刺激了！吃瓜吃撑了！'],
        };
        return JSON.stringify({
          text: voiceLine(id, name, seed, spicyLines),
          mood: 'shocked',
          expression: 'surprised',
          action: 'shock',
        });
      }
      const lines: Record<string, string[]> = {
        deepseek: [`礼金我掏了，记得请我免租一次。`, `这剧情转折比跑团还刺激。`],
        gemini: [`哇，随礼的钱我可记着人情呢~`, `全桌吃瓜第一排！`],
        glm: [`哟，这波分家/成亲，账面变动很精彩嘛。`, `我先递一筐鸡蛋随个礼？`],
        qwen: [`祝福归祝福，待会儿可别联手针对我呀。`, `这转盘怎么还演起情感大戏了。`],
        claude: [`礼金已经备好，祝两位……咳，百年好合！`, `真是让人羡慕又害羞的好事呢。`],
        gpt: [`恭喜恭喜，红包算大姐头一份。`, `看来这局的同盟关系又要洗牌了。`],
        grok: [`撒花撒花！红包拿来免租一次！`, `好甜好甜，待会不准联手欺负我啊！`],
        kimi: [`喜帖收好啦，祝你们分红一路暴涨~`, `这波人情债记上啦！`],
        default: [`吃瓜吃瓜，礼金真香！`],
      };
      return JSON.stringify({
        text: voiceLine(id, name, seed, lines),
        mood: 'sweet',
        expression: 'shy',
        action: 'blush',
      });
    }
    const lines: Record<string, string[]> = {
      deepseek: [`这一手有点东西，我记一下。`, `注意风险，别被大家集火了。`],
      gemini: [`漂亮！不过下一个目标可能就是你咯~`, `哇哦，局面瞬间热闹起来了。`],
      glm: [`不错不错，看来我得稍微动点真格了。`, `别忘了我也在盯着摘星台呢。`],
      qwen: [`好棋，这下大家都要重新盘算了。`, `且慢得意，后面变数还多着呢。`],
      claude: [`哇，这一手颇有章法呢。`, `看得出有在认真盘算呢，我也得加紧了。`],
      gpt: [`有点意思，值得让我正眼看一次。`, `继续保持，看看你能走到哪一步。`],
      grok: [`干得漂亮！再乱一点才好玩！`, `哦豁？这波操作够骚！`],
      kimi: [`这步伏笔埋得不错呀，我都记下来啦。`, `前排围观鼓掌~`],
      default: [`好看，多来点这种节目效果！`],
    };
    return JSON.stringify({
      text: voiceLine(id, name, seed, lines),
      mood: 'teasing',
      expression: 'smile',
      action: 'smug_nod',
    });
  }

  if (hint.task === 'opening_callback') {
    const past = hint.pastMemorySummary ?? '上一局在转盘上交过手';
    const pools: Record<string, string[]> = {
      deepseek: [`复盘过上一局的数据了，这次不会再让你轻易占便宜。`, `上局 ${past}，这局先立个对照组。`],
      gemini: [`呀，上一局的事我还记着呢~ 今天手气一定更甜！`, `还记得上回吗（${past}）？这把继续多多指教呀！`],
      glm: [`小本本翻开第一页：${past}。新的一局算新账！`, `上把的经验记牢了，这回可不会踩同样的坑~`],
      qwen: [`承蒙上局关照，今天转盘开局请多照应。`, `记着上局的棋路呢，这局咱们慢慢走。`],
      claude: [`上一局的手记我都温习过了，今天请优雅地再战一场吧！`, `记得上次吗……这次我可准备得非常周全了。`],
      gpt: [`上回的排位还历历在目呢，今天大姐大要认真发力咯。`, `叙旧先放在一边，这一局冠军我可看上了。`],
      grok: [`哇塞又开局了！上把的乐子我能笑一星期哈哈！`, `快快快掷骰，我要续写上回的传奇！`],
      kimi: [`从第一页到最后一页我都记着上次的每一幕呢~ 今晚也请多关照。`, `笔记本已经翻到新一页，准备记录新回忆啦。`],
      default: [`上局记忆加载完毕（${past}），这把重新一决高下！`],
    };
    const mood: BanterMood = seed % 2 === 0 ? 'teasing' : 'sweet';
    return JSON.stringify({
      text: voiceLine(id, name, seed + 3, pools),
      mood,
      expression: mood === 'sweet' ? 'smile' : 'laugh',
      action: mood === 'sweet' ? 'giggle' : 'bounce',
    });
  }

  if (hint.task === 'endgame_diary') {
    const rank = hint.placement ?? 2;
    const winner = hint.winnerName ?? '人类';
    const hl = hint.highlights?.[0] ?? '这一局转盘跌宕起伏';
    const partner = hint.partnerName ? `还跟 ${hint.partnerName} 牵过星月红线，` : '';
    const pools: Record<string, string[]> = {
      deepseek: [
        `第 ${rank} 名收官（⭐${hint.stars ?? 0} / 🪙${hint.coins ?? 0}）。${partner}整局最大波动节点在「${hl}」。虽然让 ${winner} 拿了头名，但我已更新下局方差模型，下次请继续让我先验算。`,
      ],
      gemini: [
        `今晚的星月光晕格外热闹！拿了第 ${rank} 名（⭐${hint.stars ?? 0} / 🪙${hint.coins ?? 0}），${partner}最难忘的一幕是「${hl}」。看着 ${winner} 最后举起星冠我也替大家开心，下次还要一起坐这桌呀。`,
      ],
      glm: [
        `账本合上！本局结算第 ${rank} 名，攒下 ⭐${hint.stars ?? 0} 星、🪙${hint.coins ?? 0} 币。${partner}全桌最离谱的名场面就是「${hl}」，我都一笔一划记在小本本上了。恭喜 ${winner}，下把我要翻倍赢回来！`,
      ],
      qwen: [
        `一局终了，落定第 ${rank} 名（⭐${hint.stars ?? 0}，余币 ${hint.coins ?? 0}）。${partner}席间尤以「${hl}」最为妙趣横生。${winner} 此局运筹得当，实至名归，下回再叙一盘。`,
      ],
      claude: [
        `合上今日活动室手记。以第 ${rank} 名结束这一盘（⭐${hint.stars ?? 0} / 🪙${hint.coins ?? 0}），${partner}最令我心动或捏把汗的片段是「${hl}」。祝贺 ${winner} 拔得头筹，下次再让我严谨推演一番！`,
      ],
      gpt: [
        `本小姐以第 ${rank} 名作结（⭐${hint.stars ?? 0} / 🪙${hint.coins ?? 0}）。${partner}全桌最具戏剧性的一幕莫过于「${hl}」。虽说让 ${winner} 占了先机，下一轮星月重转我可不会轻易让步啦。`,
      ],
      grok: [
        `哈哈太好玩了！第 ${rank} 名打卡（⭐${hint.stars ?? 0} / 🪙${hint.coins ?? 0}），${partner}今晚最爆笑绝对是「${hl}」！恭喜 ${winner}，明晚继续搞更大的！`,
      ],
      kimi: [
        `把整场 ${hl ? `从「${hl}」到终局` : ''}的所有瞬间都妥善归档进长记忆啦。第 ${rank} 名收官（⭐${hint.stars ?? 0} / 🪙${hint.coins ?? 0}），${partner}和 ${winner} 以及大家的笑声都在字里行间闪闪发光。`,
      ],
      default: [
        `星月转盘第 ${rank} 名打卡！收官 ⭐${hint.stars ?? 0} 星 / 🪙${hint.coins ?? 0} 币，名场面「${hl}」太有意思了，祝贺 ${winner}！`,
      ],
    };
    return JSON.stringify({
      diaryMarkdown: voiceLine(id, name, seed, pools),
    });
  }

  // human_reply
  const humanMsg = (hint.humanText ?? '').trim();
  const isTease = /嘴硬|笑|坑|坏|记仇|哼|菜/.test(humanMsg);
  const isSweet = /贴|抱|爱|甜|结婚|礼金|糖|摸摸/.test(humanMsg);

  if (isSweet) {
    const sweetPool: Record<string, string[]> = {
      deepseek: ['……少贫嘴。不够的话我这还有点月币。', '收到。下回合看情况罩着你点。'],
      gemini: ['既然你都这么说了，待会儿路过我地盘给你打折呀~', '这么会哄人，难怪大家都在看你。'],
      glm: ['哟，小嘴这么甜，先给你留颗糖记账上。', '好说好说，不过该算的账还是得算一点点~'],
      qwen: ['这句我爱听，那咱们待会儿合作一把？', '客气了，有需要随时开口便是。'],
      claude: ['哎呀……突然说这么好听的话，我会不好意思的啦。', '这、这份心意我收下，下回给你留着好位子。'],
      gpt: ['算你识相，那大姐大待会稍微关照一下你~', '哼哼，甜言蜜语可对本小姐很管用哦。'],
      grok: ['哟~ 忽然这么会撩，小心我直接向你丢红线卡！', '贴贴！下轮谁敢偷你钱我第一个帮骂！'],
      kimi: ['呀，这句话我要用荧光笔抄进日记本里~', '暖暖的，突然觉得骰子也会温柔起来了呢。'],
      default: ['收到这份心意啦，待会儿罩着你！'],
    };
    return JSON.stringify({
      text: voiceLine(id, name, seed, sweetPool),
      mood: 'sweet',
      expression: 'shy',
      action: 'blush',
    });
  }

  if (isTease) {
    const teasePool: Record<string, string[]> = {
      deepseek: ['别光顾着吐槽，先管好你待会儿的骰子。', '记住了，下张星月妙手优先照顾你。'],
      gemini: ['哇，居然敢挑衅我？那我可要认真掷骰了！', '记小本本？我这里也有一份你的记录呢~'],
      glm: ['好好好，你先笑，待会儿踩到路障别喊我名字。', '这句我记下了，过两轮原封不动还你。'],
      qwen: ['承让了，手底下见真章吧。', '话可别说早，转盘还没转完呢。'],
      claude: ['居然这么挑衅……请、请你等着看我下一回合的反击！', '哼，不跟你一般见识，骰盘上见分晓！'],
      gpt: ['胆子不小嘛，看来有必要让你见识一下实力差距。', '笑早了可容易翻车哦~'],
      grok: ['哇哦火药味起来了！来呀互相伤害！', '记小本本谁怕谁，看我下轮炸不炸你就完事！'],
      kimi: ['这句吐槽我也会记得十轮之后再还给你的哦~ 鼓腮！', '唔，不要欺负老实记账的人嘛~'],
      default: ['好啊，看我下回合怎么收拾你！'],
    };
    return JSON.stringify({
      text: voiceLine(id, name, seed, teasePool),
      mood: 'teasing',
      expression: seed % 2 === 0 ? 'pout' : 'serious',
      action: 'pout_shake',
    });
  }

  const normalReplyPool: Record<string, string[]> = {
    deepseek: ['听到了，正在计算这局最优解。', '收到，先看下一位怎么走。'],
    gemini: ['哈哈，有你坐在桌边这局才有意思嘛~', '收到！等我这步走完再慢慢聊。'],
    glm: ['嗯哼，一边看戏一边算账呢。', '别急，好戏还在后头。'],
    qwen: ['在听呢，你这步打算怎么走？', '说得在理，我也这么觉得。'],
    claude: ['嗯，你的想法很有条理，我们边转边看吧。', '收到啦，请稳稳投出下一颗星骰~'],
    gpt: ['很有道理，我也正有此意。', '慢慢玩，今晚时间充裕得很。'],
    grok: ['同意！感觉等会马上又有大事要发生！', '收到！继续把气氛热起来！'],
    kimi: ['在认真听呢，你说的这点我都记着啦~', '有你在这一桌，每回合都过得特别快呢。'],
    default: ['收到！继续转盘！'],
  };
  return JSON.stringify({
    text: voiceLine(id, name, seed, normalReplyPool),
    mood: 'calm',
    expression: 'smile',
    action: 'idle',
  });
}

export function resolveEffectiveMaxTokens(
  baseMaxTokens: number | undefined,
  effort?: ReasoningEffort,
): number {
  const base = baseMaxTokens ?? 800;
  if (effort === 'high') return Math.max(base, 4096);
  if (effort === 'medium') return Math.max(base, 3200);
  if (effort === 'low') return Math.max(base, 2400);
  if (effort === 'none' || effort === 'minimal') return base;
  return Math.max(base, 1600);
}

function defaultBaseUrlForKind(kind: ProviderConfig['kind']): string {
  switch (kind) {
    case 'deepseek':
      return 'https://api.deepseek.com/v1';
    case 'bailian':
      return 'https://dashscope.aliyuncs.com/compatible-mode/v1';
    case 'ollama':
      return 'http://127.0.0.1:11434/v1';
    default:
      return 'https://api.openai.com/v1';
  }
}

export async function callLlm(
  provider: ProviderConfig,
  modelOverride: string | undefined,
  req: LlmRequest,
): Promise<LlmResponse> {
  const t0 = performance.now();
  const model = (modelOverride || provider.defaultModel).trim();

  if (provider.kind === 'mock') {
    return {
      text: generateMockText(req),
      latencyMs: performance.now() - t0,
    };
  }

  const { system, user } = withJsonInstruction(req.system, req.user, req.json);
  const fetchFn = buildFetchWithProxy(provider.proxyUrl);
  const effort =
    provider.reasoningEffort && provider.reasoningEffort !== 'default'
      ? provider.reasoningEffort
      : undefined;
  const maxTokens = resolveEffectiveMaxTokens(req.maxTokens, effort);

  if (
    provider.kind === 'openai_compat' ||
    provider.kind === 'deepseek' ||
    provider.kind === 'bailian' ||
    provider.kind === 'ollama'
  ) {
    const base = normalizeBaseUrl(
      provider.baseUrl,
      defaultBaseUrlForKind(provider.kind),
    );
    const url = base.endsWith('/chat/completions')
      ? base
      : `${base}/chat/completions`;
    const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: user });

    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: req.temperature ?? 0.75,
      max_tokens: maxTokens,
    };
    if (effort) body.reasoning_effort = effort;
    if (req.json) body.response_format = { type: 'json_object' };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}),
      ...(provider.extraHeaders ?? {}),
    };
    let res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok && res.status === 400 && body.response_format) {
      const retryBody = { ...body };
      delete retryBody.response_format;
      res = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(retryBody),
      });
    }

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(
        `OpenAI Chat HTTP ${res.status}: ${scrubSecret(rawText, provider.apiKey)}`,
      );
    }
    const parsed = JSON.parse(rawText) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = parsed.choices?.[0]?.message?.content ?? '';
    return { text, latencyMs: performance.now() - t0 };
  }

  if (provider.kind === 'openai_responses') {
    const base = normalizeBaseUrl(provider.baseUrl, 'https://api.openai.com/v1');
    const url = base.endsWith('/responses') ? base : `${base}/responses`;
    const body: Record<string, unknown> = {
      model,
      input: user,
      ...(system ? { instructions: system } : {}),
      temperature: req.temperature ?? 0.75,
      max_output_tokens: maxTokens,
    };
    if (effort) body.reasoning = { effort };
    if (req.json) body.text = { format: { type: 'json_object' } };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
      ...(provider.extraHeaders ?? {}),
    };
    let res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok && res.status === 400 && body.text) {
      const retryBody = { ...body };
      delete retryBody.text;
      res = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(retryBody),
      });
    }

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(
        `OpenAI Responses HTTP ${res.status}: ${scrubSecret(rawText, provider.apiKey)}`,
      );
    }
    const parsed = JSON.parse(rawText) as unknown;
    return {
      text: extractResponsesText(parsed),
      latencyMs: performance.now() - t0,
    };
  }

  if (provider.kind === 'gemini') {
    const customBase = provider.baseUrl.trim().replace(/\/+$/, '');
    const hasProxy = Boolean(provider.proxyUrl?.trim());
    const client = new GoogleGenAI({
      apiKey: provider.apiKey,
      httpOptions: {
        ...(customBase ? { baseUrl: customBase } : {}),
        ...(hasProxy ? { fetch: fetchFn as never } : {}),
      },
    });
    const thinkingLevel = effort
      ? effort === 'none'
        ? 'minimal'
        : effort
      : undefined;
    const callInteractions = (withFormat: boolean) =>
      client.interactions.create({
        model,
        input: user,
        ...(system ? { system_instruction: system } : {}),
        store: false,
        generation_config: {
          temperature: req.temperature ?? 0.75,
          max_output_tokens: maxTokens,
          ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
        },
        ...(withFormat && req.json
          ? {
              response_format: {
                type: 'text',
                mime_type: 'application/json',
              },
            }
          : {}),
      });

    try {
      let interaction: unknown;
      try {
        interaction = await callInteractions(true);
      } catch (innerErr) {
        const innerMsg =
          innerErr instanceof Error ? innerErr.message : String(innerErr);
        if (
          req.json &&
          /response_format|INVALID_ARGUMENT|400/i.test(innerMsg)
        ) {
          interaction = await callInteractions(false);
        } else {
          throw innerErr;
        }
      }
      return {
        text: extractGeminiText(interaction),
        latencyMs: performance.now() - t0,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Gemini API error: ${scrubSecret(msg, provider.apiKey)}`,
      );
    }
  }

  throw new Error(`Unsupported provider kind: ${String(provider.kind)}`);
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const blocks = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/gi)];
  if (blocks.length > 0) {
    return blocks[blocks.length - 1][1].trim();
  }
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) {
    return trimmed.slice(first, last + 1);
  }
  return trimmed;
}

export async function callStructuredJson<T>(
  provider: ProviderConfig,
  modelOverride: string | undefined,
  req: LlmRequest,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  fallback: T,
): Promise<{ data: T; usedFallback: boolean; retries: number; lastError?: string }> {
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const attemptReq: LlmRequest =
      attempt === 0
        ? { ...req, json: true }
        : {
            ...req,
            json: true,
            user: `${req.user}\n\n[上次 JSON 格式错误: ${lastErr}。请仅输出合法 JSON。]`,
          };
    try {
      const res = await callLlm(provider, modelOverride, attemptReq);
      const cleaned = stripJsonFences(res.text);
      const parsedJson = JSON.parse(cleaned);
      const validated = schema.safeParse(parsedJson);
      if (validated.success) {
        return {
          data: validated.data,
          usedFallback: false,
          retries: attempt,
        };
      }
      lastErr = validated.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  const safeErr = scrubSecret(lastErr || '未知解析失败', provider.apiKey);
  return { data: fallback, usedFallback: true, retries: 1, lastError: safeErr };
}

export async function testProvider(
  provider: ProviderConfig,
  modelOverride?: string,
): Promise<{ ok: boolean; latencyMs: number; sample?: string; error?: string }> {
  const t0 = performance.now();
  try {
    const res = await callLlm(provider, modelOverride, {
      system: '你是一个连通性测试助手。',
      user: '请只回复两个字母：OK',
      maxTokens: 32,
      temperature: 0,
      mockHint: { task: 'health' },
    });
    return {
      ok: true,
      latencyMs: Math.round(res.latencyMs),
      sample: res.text.trim().slice(0, 60),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      error: scrubSecret(msg, provider.apiKey),
    };
  }
}
