import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type {
  BanterMessage,
  BanterMode,
  BanterMood,
  CausalRecord,
  CompanionAction,
  CompanionExpression,
  CompanionRuntimeConfig,
  EndgameAward,
  EventPopupPayload,
  GameState,
  PlayerState,
  ProviderConfig,
  QuickBoastOption,
  TurnDecision,
  WheelMemoryRecord,
} from '../../shared/types';
import {
  CompanionActionSchema,
  CompanionExpressionSchema,
} from '../../shared/schemas';
import { callStructuredJson } from '../agents/providers';
import { shortestPathDistance } from '../engine/board-composer';
import { decideBotTurn } from '../engine/bot-heuristic';
import { type ContentRegistry, getDefaultRegistry } from '../engine/content-registry';

const MoodSchema = z.enum([
  'smug',
  'salty',
  'sweet',
  'shocked',
  'teasing',
  'calm',
]);

export function moodToDefaultExpressionAction(mood: BanterMood): {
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

const AiTurnLlmSchema = z.object({
  openingLine: z.string().min(1).max(48),
  flagIntent: z.enum(['high_roll', 'get_star', 'safe_turn']).nullable().optional(),
  useItemId: z.string().nullable().optional(),
  itemTargetId: z.string().nullable().optional(),
  voluntaryDivorce: z.boolean().optional(),
  matchmakerProposeTargetId: z.string().nullable().optional(),
  buyStarIfAffordable: z.boolean().optional(),
  buyOrUpgradeProperty: z.boolean().optional(),
  mood: MoodSchema.optional().default('calm'),
  expression: CompanionExpressionSchema.optional(),
  action: CompanionActionSchema.optional(),
});

const ShortLineSchema = z.object({
  text: z.string().min(1).max(60),
  mood: MoodSchema.optional().default('calm'),
  expression: CompanionExpressionSchema.optional(),
  action: CompanionActionSchema.optional(),
});

function summarizeRivals(state: GameState, self: PlayerState): string {
  return state.players
    .filter((p) => p.id !== self.id)
    .map((p) => {
      const grudge = self.grudges[p.id] ?? 0;
      const partnerTag =
        p.id === self.partnerId ? ' [你的伴侣]' : p.partnerId ? ' [已婚]' : '';
      return `${p.name}(id=${p.id}): ⭐${p.stars} 💰${p.coins}${partnerTag} 恩怨=${grudge}`;
    })
    .join(' | ');
}

function summarizeRecentBanter(recentBanter: BanterMessage[]): string {
  if (recentBanter.length === 0) return '（暂无最近对话）';
  return recentBanter
    .slice(-5)
    .map((b) => `${b.playerName}: ${b.text}`)
    .join('\n');
}

export async function decideAiTurnWithLlm(
  state: GameState,
  player: PlayerState,
  companion: CompanionRuntimeConfig,
  provider: ProviderConfig,
  recentBanter: BanterMessage[],
  registry: ContentRegistry = getDefaultRegistry(),
  pastMemorySummary?: string,
): Promise<{
  decision: TurnDecision;
  openingLine: string;
  mood: BanterMood;
  expression: CompanionExpression;
  action: CompanionAction;
}> {
  const baseline = decideBotTurn(state, player.id, registry);

  const altarDist = state.starAltarNodeId
    ? shortestPathDistance(state.board, player.nodeId, state.starAltarNodeId)
    : Infinity;

  const handDesc =
    player.hand.length === 0
      ? '无手牌'
      : player.hand
          .map((id) => {
            const item = registry.getItem(id);
            return item ? `${item.id}(${item.name}: ${item.description})` : id;
          })
          .join('；');

  const hasGag = player.modifiers.some((m) => m.kind === 'gag_curse');
  const gagHint = hasGag
    ? '【注意：你当前被贴了搞笑封嘴贴，openingLine 末尾必须带一个“喵~”或夸奖其他玩家一句！】'
    : '';

  const fallbackPayload = {
    openingLine: baseline.openingLine ?? '这轮稳稳往前走~',
    flagIntent: baseline.flagIntent ?? null,
    useItemId: baseline.useItemId ?? null,
    itemTargetId: baseline.itemTargetId ?? null,
    voluntaryDivorce: Boolean(baseline.voluntaryDivorce),
    matchmakerProposeTargetId: baseline.matchmakerProposeTargetId ?? null,
    buyStarIfAffordable: baseline.buyStarIfAffordable ?? true,
    buyOrUpgradeProperty: baseline.buyOrUpgradeProperty ?? true,
    mood: 'calm' as BanterMood,
  };

  const partnerNames = player.partnerIds
    .map((id) => state.players.find((p) => p.id === id)?.name)
    .filter(Boolean)
    .join('、');
  const worldTagText =
    state.worldTags.length > 0
      ? state.worldTags.map((w) => w.label).join('、')
      : '无';

  const prompt = [
    `当前局势：第 ${state.round}/${state.config.maxRounds} 轮 | 模式=${state.config.mode === 'star_rush' ? '摘星竞速' : '星城大亨'} | 月相=${state.moonPhase} | 当前联动=${worldTagText}`,
    `你的状态：${player.name} | ⭐${player.stars}/${state.config.targetStars} | 💰${player.coins} | 距摘星台=${Number.isFinite(altarDist) ? `${altarDist}步` : '无'} | 婚约=${partnerNames || '单身'}`,
    `你的手牌：${handDesc}`,
    `其他玩家：${summarizeRivals(state, player)}`,
    `最近桌边聊天：\n${summarizeRecentBanter(recentBanter)}`,
    pastMemorySummary ? `上局历史记忆：${pastMemorySummary}` : '',
    `默认启发式建议参考：${JSON.stringify(fallbackPayload)}`,
    gagHint,
    `请结合你的人设，决定本回合行动并说一句 ≤28 字的开场大话/吐槽（openingLine），同时为自己的立绘挑选最贴合此刻心情的表情(expression: smile/calm/surprised/shy/pout/laugh/serious/aggrieved)与动作(action: idle/bounce/giggle/blush/shock/pout_shake/smug_nod/sigh)。输出严格 JSON：{openingLine, flagIntent, useItemId, itemTargetId, voluntaryDivorce, matchmakerProposeTargetId, buyStarIfAffordable, buyOrUpgradeProperty, mood, expression, action}。`,
  ]
    .filter(Boolean)
    .join('\n');

  const { data } = await callStructuredJson(
    provider,
    companion.model,
    {
      system: `你是 ${companion.name}，正在与人类和其他 AI 伴侣玩《星月转盘》桌游。\n${companion.persona}\n保持口语化、自然有趣、贴合人设，绝不要像客服或 AI 助手。`,
      user: prompt,
      maxTokens: 420,
      temperature: 0.8,
      mockHint: {
        task: 'ai_turn',
        companionId: companion.id,
        companionName: companion.name,
        round: state.round,
        seq: state.seq,
        stars: player.stars,
        coins: player.coins,
        fallbackDecision: fallbackPayload,
      },
    },
    AiTurnLlmSchema,
    fallbackPayload,
  );

  // Sanitize choices against legal state
  let safeUseItemId: string | null = null;
  if (data.useItemId && player.hand.includes(data.useItemId)) {
    const itemDef = registry.getItem(data.useItemId);
    if (itemDef && itemDef.timing === 'before_roll') {
      safeUseItemId = data.useItemId;
    }
  }

  let safeTargetId: string | null = baseline.itemTargetId ?? null;
  if (
    data.itemTargetId &&
    state.players.some((p) => p.id === data.itemTargetId && p.id !== player.id)
  ) {
    safeTargetId = data.itemTargetId;
  }

  let safeProposeId: string | null = baseline.matchmakerProposeTargetId ?? null;
  if (
    data.matchmakerProposeTargetId &&
    state.players.some(
      (p) =>
        p.id === data.matchmakerProposeTargetId &&
        p.id !== player.id &&
        p.partnerId === null &&
        state.round >= p.marriageCooldownUntilRound,
    )
  ) {
    safeProposeId = data.matchmakerProposeTargetId;
  }

  const sanitizedLine =
    hasGag && !data.openingLine.includes('喵')
      ? `${data.openingLine.slice(0, 26)} 喵~`
      : data.openingLine;

  const decision: TurnDecision = {
    ...baseline,
    openingLine: sanitizedLine,
    flagIntent: data.flagIntent ?? null,
    useItemId: safeUseItemId,
    itemTargetId: safeTargetId,
    voluntaryDivorce: Boolean(data.voluntaryDivorce && player.partnerId),
    matchmakerProposeTargetId: safeProposeId,
    buyStarIfAffordable: data.buyStarIfAffordable ?? true,
    buyOrUpgradeProperty:
      data.buyOrUpgradeProperty ?? baseline.buyOrUpgradeProperty,
  };

  const chosenMood = data.mood ?? 'calm';
  const fallbackVisual = moodToDefaultExpressionAction(chosenMood);

  return {
    decision,
    openingLine: sanitizedLine,
    mood: chosenMood,
    expression: data.expression ?? fallbackVisual.expression,
    action: data.action ?? fallbackVisual.action,
  };
}

export async function generateTurnReaction(
  state: GameState,
  actor: PlayerState,
  companion: CompanionRuntimeConfig,
  provider: ProviderConfig,
  turnEvents: CausalRecord[],
): Promise<BanterMessage | null> {
  const notable = [...turnEvents].sort((a, b) => b.dramaScore - a.dramaScore)[0];
  if (!notable || notable.dramaScore < 48) return null;

  const fallbackText =
    notable.category === 'flag_backfire'
      ? '啊这，刚才那句话可以撤回吗……'
      : notable.category === 'star'
        ? '星辉到手，美滋滋！'
        : '这波转盘有点东西啊。';

  const { data } = await callStructuredJson(
    provider,
    companion.fastModel || companion.model,
    {
      system: `你是 ${companion.name}。\n${companion.persona}\n用 ≤30 字自然口吻对刚才的回合结果发表一句感想（得意/抱怨/自嘲），并为你的立绘选择最合拍的表情(expression: smile/calm/surprised/shy/pout/laugh/serious/aggrieved)和动作(action: idle/bounce/giggle/blush/shock/pout_shake/smug_nod/sigh)。输出 JSON：{text, mood, expression, action}。`,
      user: `刚才发生了：${notable.summary}\n你当前 ⭐${actor.stars} 💰${actor.coins}。请简短吐槽或得意一句：`,
      maxTokens: 200,
      temperature: 0.85,
      mockHint: {
        task: 'turn_reaction',
        companionId: companion.id,
        companionName: companion.name,
        round: state.round,
        seq: state.seq,
        eventSummary: notable.summary,
        eventCategory: notable.category,
      },
    },
    ShortLineSchema,
    { text: fallbackText, mood: 'calm' as BanterMood },
  );

  const reactMood = data.mood ?? 'calm';
  const reactVis = moodToDefaultExpressionAction(reactMood);
  return {
    id: `msg_${randomUUID().slice(0, 8)}`,
    round: state.round,
    turnSeq: state.seq,
    playerId: actor.id,
    playerName: actor.name,
    color: actor.color,
    avatarEmoji: companion.avatarEmoji,
    isHuman: false,
    kind: 'reaction',
    mood: reactMood,
    expression: data.expression ?? reactVis.expression,
    action: data.action ?? reactVis.action,
    text: data.text,
    createdAt: new Date().toISOString(),
  };
}

export async function orchestrateInterjections(params: {
  state: GameState;
  actorId: string;
  turnEvents: CausalRecord[];
  companions: CompanionRuntimeConfig[];
  getProvider: (providerId: string) => ProviderConfig | null;
  cooldownMap: Map<string, number>;
  banterMode: BanterMode;
  onMessage: (msg: BanterMessage) => void;
}): Promise<void> {
  const {
    state,
    actorId,
    turnEvents,
    companions,
    getProvider,
    cooldownMap,
    banterMode,
    onMessage,
  } = params;

  const notable = [...turnEvents].sort((a, b) => b.dramaScore - a.dramaScore)[0];
  if (!notable) return;

  const minDrama =
    banterMode === 'quiet' ? 78 : banterMode === 'chaotic' ? 35 : 48;
  if (notable.dramaScore < minDrama) return;

  const maxSpeakers =
    banterMode === 'quiet'
      ? 1
      : notable.dramaScore >= 75 || banterMode === 'chaotic'
        ? 2
        : 1;

  const actor = state.players.find((p) => p.id === actorId);
  if (!actor) return;

  const candidates = state.players
    .filter((p) => !p.isHuman && p.id !== actorId)
    .map((p) => {
      const comp = companions.find((c) => c.id === p.companionId || c.name === p.name);
      if (!comp) return null;
      let score = 0;
      if (notable.targetIds.includes(p.id)) score += 50;
      if (p.id === actor.partnerId) score += 35;
      if ((p.grudges[actor.id] ?? 0) >= 20) score += 25;
      const lastSpokeRound = cooldownMap.get(p.id) ?? 0;
      if (banterMode !== 'chaotic' && lastSpokeRound >= state.round) {
        score -= 40;
      } else {
        score += 25;
      }
      return { player: p, companion: comp, score };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null && x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSpeakers);

  await Promise.all(
    candidates.map(async ({ player, companion }) => {
      const provider = getProvider(companion.providerId);
      if (!provider) return;
      cooldownMap.set(player.id, state.round);

      const { data } = await callStructuredJson(
        provider,
        companion.fastModel || companion.model,
        {
          system: `你是 ${companion.name}。\n${companion.persona}\n现在是别人（${actor.name}）的回合，你作为旁观牌友插嘴接茬一句（≤28字，接梗/幸灾乐祸/吃瓜/护短），并挑选你的表情(expression: smile/calm/surprised/shy/pout/laugh/serious/aggrieved)和动作(action: idle/bounce/giggle/blush/shock/pout_shake/smug_nod/sigh)。输出 JSON：{text, mood, expression, action}。`,
          user: `事件：${notable.summary}\n你与 ${actor.name} 的恩怨值=${player.grudges[actor.id] ?? 0}。请插嘴一句：`,
          maxTokens: 180,
          temperature: 0.9,
          mockHint: {
            task: 'interjection',
            companionId: companion.id,
            companionName: companion.name,
            round: state.round,
            seq: state.seq,
            targetName: actor.name,
            eventSummary: notable.summary,
            eventCategory: notable.category,
          },
        },
        ShortLineSchema,
        { text: '哇，这把节目效果拉满了！', mood: 'teasing' as BanterMood },
      );

      const interjMood = data.mood ?? 'teasing';
      const interjVis = moodToDefaultExpressionAction(interjMood);
      onMessage({
        id: `msg_${randomUUID().slice(0, 8)}`,
        round: state.round,
        turnSeq: state.seq,
        playerId: player.id,
        playerName: player.name,
        color: player.color,
        avatarEmoji: companion.avatarEmoji,
        isHuman: false,
        kind: 'interjection',
        mood: interjMood,
        expression: data.expression ?? interjVis.expression,
        action: data.action ?? interjVis.action,
        text: data.text,
        replyToPlayerId: actor.id,
        createdAt: new Date().toISOString(),
      });
    }),
  );
}

export async function replyToHumanBanter(params: {
  state: GameState;
  humanPlayer: PlayerState;
  humanMsg: BanterMessage;
  recentBanter: BanterMessage[];
  companions: CompanionRuntimeConfig[];
  getProvider: (providerId: string) => ProviderConfig | null;
  mentionPlayerIds?: string[];
  onMessage: (msg: BanterMessage) => void;
}): Promise<void> {
  const {
    state,
    humanPlayer,
    humanMsg,
    recentBanter,
    companions,
    getProvider,
    mentionPlayerIds,
    onMessage,
  } = params;

  const aiPlayers = state.players.filter((p) => !p.isHuman);
  if (aiPlayers.length === 0) return;

  const lowerText = humanMsg.text.toLowerCase();
  const explicit = aiPlayers.filter(
    (p) =>
      mentionPlayerIds?.includes(p.id) ||
      lowerText.includes(p.name.toLowerCase()) ||
      (p.companionId && lowerText.includes(p.companionId.toLowerCase())),
  );

  let responders = explicit.slice(0, 2);
  if (responders.length === 0) {
    // Pick current turn AI (if AI) or human's partner or 1st AI
    const currentP = state.players[state.currentPlayerIndex];
    const pool: PlayerState[] = [];
    if (!currentP.isHuman) pool.push(currentP);
    if (humanPlayer.partnerId) {
      const partner = aiPlayers.find((p) => p.id === humanPlayer.partnerId);
      if (partner && !pool.some((x) => x.id === partner.id)) pool.push(partner);
    }
    for (const p of aiPlayers) {
      if (!pool.some((x) => x.id === p.id)) pool.push(p);
    }
    responders = pool.slice(0, Math.min(2, pool.length));
    // Usually 1 responder unless someone mentioned @all / 大家
    if (!/大家|各位|你们|全桌/.test(humanMsg.text)) {
      responders = responders.slice(0, 1);
    }
  }

  const latestLedger = state.ledger
    .slice(-3)
    .map((r) => r.summary)
    .join('；');

  await Promise.all(
    responders.map(async (ai) => {
      const companion = companions.find(
        (c) => c.id === ai.companionId || c.name === ai.name,
      );
      if (!companion) return;
      const provider = getProvider(companion.providerId);
      if (!provider) return;

      const { data } = await callStructuredJson(
        provider,
        companion.fastModel || companion.model,
        {
          system: `你是 ${companion.name}，正在和人类玩家「${humanPlayer.name}」以及同伴玩《星月转盘》。\n${companion.persona}\n人类刚在牌桌边插嘴说话了，请你用符合人设的口吻快速接一句（≤32字），不要长篇大论，并为你的立绘挑选此时表情(expression: smile/calm/surprised/shy/pout/laugh/serious/aggrieved)与动作(action: idle/bounce/giggle/blush/shock/pout_shake/smug_nod/sigh)。输出 JSON：{text, mood, expression, action}。`,
          user: `当前轮次：第 ${state.round} 轮 | 近期战报：${latestLedger || '刚开局'}\n最近聊天：\n${summarizeRecentBanter(recentBanter)}\n${humanPlayer.name} 刚说：「${humanMsg.text}」\n你的回复：`,
          maxTokens: 180,
          temperature: 0.9,
          mockHint: {
            task: 'human_reply',
            companionId: companion.id,
            companionName: companion.name,
            round: state.round,
            seq: state.seq,
            humanText: humanMsg.text,
          },
        },
        ShortLineSchema,
        { text: '哈哈，收到！先看转盘怎么走~', mood: 'calm' as BanterMood },
      );

      const replyMood = data.mood ?? 'calm';
      const replyVis = moodToDefaultExpressionAction(replyMood);
      onMessage({
        id: `msg_${randomUUID().slice(0, 8)}`,
        round: state.round,
        turnSeq: state.seq,
        playerId: ai.id,
        playerName: ai.name,
        color: ai.color,
        avatarEmoji: companion.avatarEmoji,
        isHuman: false,
        kind: 'human_reply',
        mood: replyMood,
        expression: data.expression ?? replyVis.expression,
        action: data.action ?? replyVis.action,
        text: data.text,
        replyToPlayerId: humanPlayer.id,
        createdAt: new Date().toISOString(),
      });
    }),
  );
}

export function buildQuickHumanPrompts(
  state: GameState,
  humanPlayer: PlayerState | undefined,
): { quickBoasts: QuickBoastOption[]; quickChats: string[] } {
  const quickBoasts: QuickBoastOption[] = [
    {
      label: '🎲 这把必掷大点！',
      text: '看我这把稳稳摇个大点数飞起来！',
      flagIntent: 'high_roll',
    },
    {
      label: '⭐ 本回合必须摘星',
      text: '都别拦着我，这回合必拿一颗星！',
      flagIntent: 'get_star',
    },
    {
      label: '🛡️ 低调保钱包',
      text: '我只求安稳过这一轮，绝对不亏钱。',
      flagIntent: 'safe_turn',
    },
  ];

  if (humanPlayer && state.starAltarNodeId) {
    const dist = shortestPathDistance(
      state.board,
      humanPlayer.nodeId,
      state.starAltarNodeId,
    );
    if (dist <= 6 && humanPlayer.coins >= state.config.starCost) {
      quickBoasts[1] = {
        label: `⭐ 冲刺摘星（仅差${dist}步）`,
        text: `离摘星台只差 ${dist} 步了，这颗星我收定了！`,
        flagIntent: 'get_star',
      };
    }
  }

  const quickChats = [
    '😏 让你嘴硬！',
    '👏 这波漂亮',
    '🫵 小本本记下了',
    '🫂 摸摸不哭',
    '💍 谁来跟我结个星月婚约随礼？',
  ];

  const latest = state.ledger[state.ledger.length - 1];
  if (latest?.category === 'flag_backfire') {
    quickChats[0] = '🤣 现世报来得太快了吧！';
  } else if (latest?.category === 'divorce') {
    quickChats[4] = '🍉 好家伙，分家产现场吃瓜！';
  } else if (latest?.category === 'trap') {
    quickChats[2] = '💣 到底是谁在这里埋的坑！';
  }

  return { quickBoasts, quickChats };
}

export function computeEndgameAwards(state: GameState): EndgameAward[] {
  if (state.status !== 'finished' || state.standings.length === 0) return [];
  const awards: EndgameAward[] = [];
  const champion = state.standings[0];

  awards.push({
    id: 'champion',
    title: state.config.mode === 'star_rush' ? '星月摘星王' : '星城大富豪',
    emoji: '👑',
    winnerId: champion.playerId,
    winnerName: champion.name,
    reason: state.winReason ?? `以 ${champion.stars} 星 ${champion.netWorth} 净资产夺冠！`,
  });

  const topBackfire = [...state.players].sort(
    (a, b) => b.stats.flagsBackfired - a.stats.flagsBackfired,
  )[0];
  if (topBackfire && topBackfire.stats.flagsBackfired > 0) {
    awards.push({
      id: 'flag_king',
      title: '最佳嘴硬翻车王',
      emoji: '💥',
      winnerId: topBackfire.id,
      winnerName: topBackfire.name,
      reason: `全桌立 Flag 当场打脸 ${topBackfire.stats.flagsBackfired} 次！`,
    });
  }

  const topDramaLove = [...state.players].sort(
    (a, b) =>
      b.stats.marriagesCount +
      b.stats.divorcesCount -
      (a.stats.marriagesCount + a.stats.divorcesCount),
  )[0];
  if (
    topDramaLove &&
    topDramaLove.stats.marriagesCount + topDramaLove.stats.divorcesCount > 0
  ) {
    awards.push({
      id: 'marriage_drama',
      title: '星月情感大戏主角',
      emoji: '💍',
      winnerId: topDramaLove.id,
      winnerName: topDramaLove.name,
      reason: `历经 ${topDramaLove.stats.marriagesCount} 次成婚与 ${topDramaLove.stats.divorcesCount} 次分家！`,
    });
  }

  const topTrap = [...state.players].sort(
    (a, b) => b.stats.trapsTriggeredByOthers - a.stats.trapsTriggeredByOthers,
  )[0];
  if (topTrap && topTrap.stats.trapsTriggeredByOthers > 0) {
    awards.push({
      id: 'trap_master',
      title: '暗巷挖坑大师',
      emoji: '🚧',
      winnerId: topTrap.id,
      winnerName: topTrap.name,
      reason: `成功坑中对手 ${topTrap.stats.trapsTriggeredByOthers} 次！`,
    });
  }

  const topBailout = [...state.players].sort(
    (a, b) => b.stats.bailoutsReceived - a.stats.bailoutsReceived,
  )[0];
  if (topBailout && topBailout.stats.bailoutsReceived > 0) {
    awards.push({
      id: 'bailout_survivor',
      title: '不屈低保战神',
      emoji: '🛟',
      winnerId: topBailout.id,
      winnerName: topBailout.name,
      reason: `领了 ${topBailout.stats.bailoutsReceived} 次星月低保依然陪大家笑到最后！`,
    });
  }

  return awards;
}

export function buildPopupFromEvents(
  state: GameState,
  turnEvents: CausalRecord[],
  options: { forceShow?: boolean; itemId?: string } = {},
  registry: ContentRegistry = getDefaultRegistry(),
): EventPopupPayload | null {
  if (turnEvents.length === 0) return null;

  const priority = [...turnEvents].sort((a, b) => b.dramaScore - a.dramaScore)[0];
  const hasExplicitPopupTag = turnEvents.some(
    (e) =>
      e.tags.includes('show_popup') ||
      e.tags.includes('remarry_breakup') ||
      e.tags.includes('trio_marriage') ||
      e.tags.includes('counter_reflect') ||
      e.tags.includes('counter_shield') ||
      e.tags.includes('flag_backfire') ||
      e.tags.includes('jinx_transfer') ||
      e.tags.includes('lottery_jackpot') ||
      e.tags.includes('chain_followup'),
  );

  if (!options.forceShow && !hasExplicitPopupTag && priority.dramaScore < 72) {
    return null;
  }

  // Merge coin deltas across relevant turn events (excluding dice/lap)
  const mergedDeltas: Record<string, number> = {};
  for (const ev of turnEvents) {
    if (ev.category === 'dice' || ev.category === 'lap') continue;
    for (const [pid, d] of Object.entries(ev.coinDeltas)) {
      if (d !== 0) mergedDeltas[pid] = (mergedDeltas[pid] ?? 0) + d;
    }
  }
  const coinDeltas = Object.entries(mergedDeltas).map(([pid, delta]) => ({
    playerName: state.players.find((p) => p.id === pid)?.name ?? pid,
    delta,
  }));

  const isRemarry = turnEvents.some((e) => e.tags.includes('remarry_breakup'));
  const isTrio = turnEvents.some((e) => e.tags.includes('trio_marriage'));
  const isMarriage = priority.category === 'marriage';
  const isDivorce = priority.category === 'divorce';
  const isCounter = priority.tags.some((t) => t.startsWith('counter_'));
  const isBackfire = priority.category === 'flag_backfire';

  let kind: EventPopupPayload['kind'] = 'event';
  let emoji = '✨';
  let title = '星月奇遇';
  let tone: EventPopupPayload['tone'] = 'cyan';

  if (isRemarry) {
    kind = 'remarry';
    emoji = '💔';
    title = '移情重婚大地震！';
    tone = 'danger';
  } else if (isTrio) {
    kind = 'marriage';
    emoji = '💞';
    title = '天降奇缘 · 三人结婚！';
    tone = 'rose';
  } else if (isMarriage) {
    kind = 'marriage';
    emoji = '💍';
    title = '星月婚约缔结！';
    tone = 'rose';
  } else if (isDivorce) {
    kind = 'divorce';
    emoji = '📜';
    title = '和平离婚 · 家产均分';
    tone = 'purple';
  } else if (isCounter) {
    kind = 'counter';
    emoji = '🪞';
    title = priority.tags.includes('counter_reflect') ? '星镜反射反杀！' : '月神护盾抵挡！';
    tone = 'gold';
  } else if (isBackfire) {
    kind = 'flag_backfire';
    emoji = '💥';
    title = '立 Flag 现场翻车！';
    tone = 'danger';
  } else if (options.itemId || priority.category === 'item') {
    kind = 'item';
    emoji = '🪄';
    const item = options.itemId ? registry.getItem(options.itemId) : undefined;
    title = item ? `道具发动 · ${item.name}` : '星月道具发动';
    tone = 'cyan';
  } else if (priority.tags.includes('chain_followup')) {
    kind = 'chain';
    emoji = '🔗';
    title = '联动事件触发！';
    tone = 'purple';
  } else if (priority.category === 'star') {
    emoji = '⭐';
    title = '星辉摘取！';
    tone = 'gold';
  } else if (priority.tags.includes('jinx_transfer') || priority.tags.includes('jinx_attached')) {
    emoji = '👻';
    title = '小衰神出没！';
    tone = 'purple';
  }

  const eventTag = priority.tags.find((t) => t.startsWith('evt_'));
  const eventDef = eventTag ? registry.getEvent(eventTag) : undefined;
  if (eventDef && !isRemarry && !isTrio && !isDivorce) {
    title = eventDef.title;
  }

  const description = turnEvents
    .filter((e) => e.category !== 'dice' && e.category !== 'lap' && e.dramaScore >= 40)
    .map((e) => e.summary)
    .join('\n') || priority.summary;

  return {
    id: `pop_${state.round}_${state.seq}_${randomUUID().slice(0, 6)}`,
    kind,
    title,
    emoji,
    subtitle: `第 ${state.round} 轮`,
    description,
    chainHint: eventDef?.chainHint,
    coinDeltas,
    tone,
  };
}

const DiaryOutputSchema = z.object({
  diaryMarkdown: z.string().min(1).max(600),
});

export async function generateOpeningCallback(
  companion: CompanionRuntimeConfig,
  provider: ProviderConfig,
  pastMemory: WheelMemoryRecord,
  humanName: string,
): Promise<BanterMessage | null> {
  const pastSummary = `上次(${pastMemory.playedAt.slice(0, 10)})第${pastMemory.placement}名，胜者${pastMemory.winnerName}${pastMemory.highlights[0] ? `，名场面「${pastMemory.highlights[0].slice(0, 28)}」` : ''}`;
  const fallbackText = `上一局拿了第 ${pastMemory.placement} 名，今天跟 ${humanName} 再战一局可不会手软哦~`;

  const { data } = await callStructuredJson(
    provider,
    companion.model,
    {
      system: `你是 ${companion.name}。\n${companion.persona}\n新开一局《星月转盘》时，你突然想起上一局和大家玩过的记忆，用 ≤32 字自然地打个招呼或调侃一句（不要念系统格式），并选择表情(expression: smile/calm/surprised/shy/pout/laugh/serious/aggrieved)与动作(action: idle/bounce/giggle/blush/shock/pout_shake/smug_nod/sigh)。`,
      user: `人类玩家名字：${humanName}\n你的上局记忆：${pastSummary}\n你的上局手记片段：${pastMemory.diaryMarkdown.slice(0, 160)}\n输出 JSON：{text, mood, expression, action}`,
      maxTokens: 160,
      temperature: 0.85,
      mockHint: {
        task: 'opening_callback',
        companionId: companion.id,
        companionName: companion.name,
        round: 1,
        seq: 1,
        pastMemorySummary: pastSummary,
      },
    },
    ShortLineSchema,
    { text: fallbackText, mood: 'teasing' as const },
  );

  const cbMood = data.mood ?? 'teasing';
  const cbVis = moodToDefaultExpressionAction(cbMood);
  return {
    id: `msg_${randomUUID().slice(0, 8)}`,
    round: 1,
    turnSeq: 0,
    playerId: companion.id,
    playerName: companion.name,
    color: companion.color,
    avatarEmoji: companion.avatarEmoji,
    isHuman: false,
    kind: 'interjection',
    mood: cbMood,
    expression: data.expression ?? cbVis.expression,
    action: data.action ?? cbVis.action,
    text: data.text,
    createdAt: new Date().toISOString(),
  };
}

export async function generateEndgameDiaries(
  state: GameState,
  companions: CompanionRuntimeConfig[],
  awards: EndgameAward[],
  getProvider: (providerId: string) => ProviderConfig | undefined,
): Promise<WheelMemoryRecord[]> {
  if (state.status !== 'finished') return [];

  const winnerName = state.standings[0]?.name ?? '未知胜者';
  const highDrama = state.ledger
    .filter((r) => r.dramaScore >= 55)
    .slice(-8)
    .reverse();
  const baseList = highDrama.length > 0 ? highDrama : state.ledger.slice(-6).reverse();
  const highlights = Array.from(new Set(baseList.map((r) => r.summary))).slice(0, 5);
  const playedAt = new Date().toISOString();

  const aiPlayers = state.players.filter((p) => !p.isHuman);
  const results = await Promise.all(
    aiPlayers.map(async (player): Promise<WheelMemoryRecord> => {
      const companion =
        companions.find(
          (c) => c.id === player.companionId || c.name === player.name,
        ) ?? companions[0];
      const placement =
        Math.max(
          1,
          state.standings.findIndex((s) => s.playerId === player.id) + 1,
        ) || state.players.length;
      const partnerNames = player.partnerIds
        .map((pid) => state.players.find((p) => p.id === pid)?.name)
        .filter((n): n is string => Boolean(n));
      const playerAwards = awards
        .filter((a) => a.winnerId === player.id)
        .map((a) => `${a.emoji} ${a.title}`);

      const provider =
        (companion && getProvider(companion.providerId)) ?? getProvider('mock');

      const fallbackDiary = `本局以第 ${placement} 名收官（⭐${player.stars} 星 / 🪙${player.coins} 星币），整桌胜者是 ${winnerName}。${
        highlights[0] ? `最让人难忘的是「${highlights[0]}」。` : ''
      }下次星月转盘开局我还要继续跟大家较量！`;

      let diaryMarkdown = fallbackDiary;
      if (provider && companion) {
        const { data } = await callStructuredJson(
          provider,
          companion.model,
          {
            system: `你是 ${companion.name}。\n${companion.persona}\n刚刚在《星月转盘》打完一局游戏，请你以第一人称写一篇 80~180 字的「活动室手记/日记」，保留自己说话风格，回顾这局的名场面、胜负和感情羁绊。`,
            user: [
              `游戏模式：${state.config.mode === 'star_rush' ? '摘星竞速' : '星城大亨'}`,
              `你的成绩：第 ${placement} 名 | ⭐${player.stars} 星 | 🪙${player.coins} 星币`,
              `本局冠军：${winnerName}`,
              `婚姻/羁绊：${partnerNames.length > 0 ? partnerNames.join('、') : '单身自由行'}`,
              `终局称号：${playerAwards.length > 0 ? playerAwards.join('、') : '重在参与'}`,
              `全桌名场面：\n${highlights.map((h) => `- ${h}`).join('\n')}`,
              `输出 JSON：{ "diaryMarkdown": "..." }`,
            ].join('\n'),
            maxTokens: 360,
            temperature: 0.8,
            mockHint: {
              task: 'endgame_diary',
              companionId: companion.id,
              companionName: companion.name,
              round: state.round,
              seq: state.seq,
              stars: player.stars,
              coins: player.coins,
              placement,
              winnerName,
              partnerName: partnerNames[0] ?? null,
              highlights,
            },
          },
          DiaryOutputSchema,
          { diaryMarkdown: fallbackDiary },
        );
        diaryMarkdown = data.diaryMarkdown;
      }

      return {
        gameId: state.gameId,
        companionId: companion?.id ?? player.companionId ?? player.id,
        companionName: companion?.name ?? player.name,
        playedAt,
        mode: state.config.mode,
        placement,
        winnerName,
        stars: player.stars,
        coins: player.coins,
        partnerNames,
        awards: playerAwards,
        highlights,
        diaryMarkdown,
      };
    }),
  );

  return results;
}
