import { RulesetConfigSchema } from '../../shared/schemas';
import type {
  CausalRecord,
  GameState,
  PlayerPublicSummary,
  PlayerPublicView,
  PlayerState,
  PreRollAction,
  RulesetConfig,
  StandingEntry,
  TurnDecision,
} from '../../shared/types';
import { pickNextStarAltarNode } from './board-helpers';
import {
  composeBoard,
  computeNextBranchToward,
} from './board-composer';
import { type ContentRegistry, getDefaultRegistry } from './content-registry';
import {
  addWorldTag,
  adjustGrudge,
  applyBailoutIfNeeded,
  clearWorldTag,
  executeDivorce,
  executeEffects,
  executeMarriage,
  executeNearestMarriage,
  getCoinMultiplier,
  getPlayer,
  giveRandomItemToPlayer,
  pushLedgerRecord,
  syncPartnerFields,
  type TurnRuntimeFlags,
} from './effect-pipeline';
import { createRngCursor, nextInt, type RngCursor, weightedPick } from './rng';

export interface CreateGameInput {
  gameId?: string;
  seed?: number;
  presetId?: string;
  configOverrides?: Partial<RulesetConfig>;
  players: {
    id: string;
    name: string;
    isHuman: boolean;
    companionId?: string;
    color: string;
  }[];
}

export interface StepTurnResult {
  state: GameState;
  turnEvents: CausalRecord[];
  diceRolls: number[];
  rollTotal: number;
  pathNodeIds: string[];
}

export function calcNetWorth(state: GameState, player: PlayerState): number {
  let propertyValue = 0;
  for (const nodeId of state.board.nodeOrder) {
    const node = state.board.nodes[nodeId];
    if (node.ownerId === player.id && node.price) {
      const upgradeBonus = Math.max(0, node.level - 1) * Math.round(node.price * 0.6);
      propertyValue += node.price + upgradeBonus;
    }
  }
  return player.coins + player.stars * state.config.starCost + propertyValue;
}

export function computeStandings(state: GameState): StandingEntry[] {
  const entries: StandingEntry[] = state.players.map((p) => ({
    playerId: p.id,
    name: p.name,
    stars: p.stars,
    coins: p.coins,
    netWorth: calcNetWorth(state, p),
    rank: 1,
  }));

  entries.sort((a, b) => {
    if (state.config.mode === 'star_rush') {
      if (b.stars !== a.stars) return b.stars - a.stars;
      if (b.netWorth !== a.netWorth) return b.netWorth - a.netWorth;
      return b.coins - a.coins;
    }
    if (b.netWorth !== a.netWorth) return b.netWorth - a.netWorth;
    if (b.coins !== a.coins) return b.coins - a.coins;
    return b.stars - a.stars;
  });

  entries.forEach((entry, i) => {
    entry.rank = i + 1;
  });
  return entries;
}

export function createGame(
  input: CreateGameInput,
  registry: ContentRegistry = getDefaultRegistry(),
): GameState {
  if (input.players.length < 2 || input.players.length > 6) {
    throw new Error(`Player count must be 2..6, got ${input.players.length}`);
  }

  const preset = registry.getPreset(input.presetId ?? 'standard_15_20m');
  const mergedConfig = RulesetConfigSchema.parse({
    ...preset.config,
    ...input.configOverrides,
  });

  const seed = input.seed ?? Date.now();
  const rng = createRngCursor(seed);
  const template = registry.getMapTemplate(mergedConfig.mapTemplateId);
  const board = composeBoard(template, mergedConfig.nodeCount, rng);

  const players: PlayerState[] = input.players.map((p) => ({
    id: p.id,
    name: p.name,
    isHuman: p.isHuman,
    companionId: p.companionId,
    color: p.color,
    nodeId: board.startNodeId,
    coins: mergedConfig.startingCoins,
    stars: 0,
    hand: [],
    partnerId: null,
    partnerIds: [],
    marriageCooldownUntilRound: 0,
    weddingGiftsReceived: 0,
    pendingDiceOverride: null,
    pendingExtraDice: 0,
    modifiers: [],
    activeFlag: null,
    grudges: {},
    stats: {
      starsBought: 0,
      rentPaid: 0,
      rentCollected: 0,
      rentWaivedForPartner: 0,
      itemsUsed: 0,
      trapsTriggeredByOthers: 0,
      flagsBackfired: 0,
      marriagesCount: 0,
      divorcesCount: 0,
      weddingGiftsCollected: 0,
      bailoutsReceived: 0,
    },
  }));

  const state: GameState = {
    gameId: input.gameId ?? `smw_${seed}`,
    seed,
    rngState: rng.state,
    config: mergedConfig,
    board,
    players,
    marriages: [],
    worldTags: [],
    lotteryPot: 0,
    lastRemarrierId: null,
    currentPlayerIndex: 0,
    round: 1,
    moonPhase: 'new_moon',
    starAltarNodeId: null,
    traps: [],
    ledger: [],
    status: 'playing',
    winnerId: null,
    winReason: null,
    standings: [],
    seq: 0,
  };

  // Deal starting items
  for (const player of state.players) {
    for (let i = 0; i < mergedConfig.startingItems; i++) {
      giveRandomItemToPlayer(state, player, rng, registry);
    }
  }

  // Spawn initial Star Altar opposite to start node in star_rush mode
  if (mergedConfig.mode === 'star_rush') {
    const midIdx = Math.floor(board.nodeOrder.length / 2);
    const midId = board.nodeOrder[midIdx];
    state.starAltarNodeId =
      midId && midId !== board.startNodeId && board.nodes[midId].tileType !== 'portal'
        ? midId
        : pickNextStarAltarNode(state, null, rng);
  }

  state.rngState = rng.state;
  state.standings = computeStandings(state);
  return state;
}

function updateMoonPhaseAndRoundSetup(
  state: GameState,
  turnEvents: CausalRecord[],
  rng: RngCursor,
  registry: ContentRegistry,
): void {
  const tideStart =
    state.config.maxRounds - state.config.moonTideLastRounds + 1;
  const prevPhase = state.moonPhase;

  if (state.config.moonTideLastRounds > 0 && state.round >= tideStart) {
    state.moonPhase = 'full_moon_tide';
  } else if (state.round >= Math.ceil(state.config.maxRounds / 2)) {
    state.moonPhase = 'waxing';
  } else {
    state.moonPhase = 'new_moon';
  }

  // Expire outdated world tags at start of round
  if (state.currentPlayerIndex === 0) {
    state.worldTags = state.worldTags.filter(
      (w) => w.expiresAfterRound >= state.round,
    );
  }

  // At the start of each full_moon_tide round, distribute 1 free item to everyone
  if (state.currentPlayerIndex === 0 && state.moonPhase === 'full_moon_tide') {
    const gained: string[] = [];
    for (const p of state.players) {
      const id = giveRandomItemToPlayer(state, p, rng, registry);
      if (id) {
        gained.push(`${p.name}→${registry.getItem(id)?.name ?? id}`);
      }
    }
    pushLedgerRecord(state, turnEvents, {
      turnOwnerId: state.players[state.currentPlayerIndex].id,
      actorId: state.players[state.currentPlayerIndex].id,
      targetIds: state.players.map((p) => p.id),
      category: 'event',
      summary:
        prevPhase !== 'full_moon_tide'
          ? `🌕 满月潮汐降临！正向收益 ×1.5，全员免费摸牌：${gained.join('、') || '手牌已满'}`
          : `🌕 满月潮汐持续涌动！全员补牌：${gained.join('、') || '手牌已满'}`,
      coinDeltas: {},
      starDeltas: {},
      dramaScore: 76,
      tags: ['moon_tide'],
    });
  }
}

function ownerHasFullZone(state: GameState, ownerId: string, zoneId?: string): boolean {
  if (!zoneId) return false;
  const zoneProps = state.board.nodeOrder
    .map((id) => state.board.nodes[id])
    .filter((n) => n.tileType === 'property' && n.zone === zoneId);
  if (zoneProps.length === 0) return false;
  return zoneProps.every((n) => n.ownerId === ownerId);
}

function resolveDefaultItemTarget(
  state: GameState,
  actor: PlayerState,
  selector: string,
  explicitTargetId?: string | null,
): string | null {
  if (explicitTargetId && state.players.some((p) => p.id === explicitTargetId)) {
    return explicitTargetId;
  }
  const others = state.players.filter((p) => p.id !== actor.id);
  if (others.length === 0) return null;

  switch (selector) {
    case 'self':
    case 'current_node':
    case 'all_players':
      return actor.id;
    case 'richest_other':
      return [...others].sort((a, b) => b.coins - a.coins)[0].id;
    case 'single_other': {
      const single = others.find(
        (p) =>
          p.partnerIds.length === 0 && state.round >= p.marriageCooldownUntilRound,
      );
      return single?.id ?? others[0].id;
    }
    case 'married_couple': {
      const married = state.players.find((p) => p.partnerIds.length > 0);
      return married?.id ?? null;
    }
    default:
      return [...others].sort((a, b) => b.stars - a.stars || b.coins - a.coins)[0]
        .id;
  }
}

export function normalizeLegacyState(state: GameState): GameState {
  state.marriages = state.marriages ?? [];
  state.worldTags = state.worldTags ?? [];
  state.lotteryPot = state.lotteryPot ?? 0;
  state.lastRemarrierId = state.lastRemarrierId ?? null;
  for (const p of state.players) {
    p.partnerIds = p.partnerIds ?? (p.partnerId ? [p.partnerId] : []);
    p.pendingDiceOverride = p.pendingDiceOverride ?? null;
    p.pendingExtraDice = p.pendingExtraDice ?? 0;
  }
  if (state.marriages.length === 0) {
    const seen = new Set<string>();
    for (const p of state.players) {
      if (p.partnerId && !seen.has(p.id) && !seen.has(p.partnerId)) {
        seen.add(p.id);
        seen.add(p.partnerId);
        state.marriages.push({
          id: `mar_legacy_${p.id}`,
          memberIds: [p.id, p.partnerId],
          formedRound: state.round,
        });
      }
    }
  }
  syncPartnerFields(state);
  return state;
}

export function executePreRollAction(
  prevState: GameState,
  playerId: string,
  action: PreRollAction,
  registry: ContentRegistry = getDefaultRegistry(),
): { state: GameState; turnEvents: CausalRecord[]; itemId?: string } {
  if (prevState.status === 'finished') {
    throw new Error('Cannot execute pre-roll action on a finished game');
  }
  const state = normalizeLegacyState(structuredClone(prevState));
  const active = state.players[state.currentPlayerIndex];
  if (active.id !== playerId) {
    throw new Error(`Not ${playerId}'s turn`);
  }

  const rng: RngCursor = { state: state.rngState };
  const turnEvents: CausalRecord[] = [];
  const runtimeFlags: TurnRuntimeFlags = {
    overrideDiceValue: null,
    extraDiceCount: 0,
    bailedOutThisTurn: new Set<string>(),
  };

  if (action.kind === 'divorce') {
    if (active.partnerIds.length === 0) {
      throw new Error('你当前还没有缔结星月婚约');
    }
    executeDivorce(state, active.id, false, '和平离婚', turnEvents);
  } else if (action.kind === 'use_item') {
    const handIdx = active.hand.indexOf(action.itemId);
    const itemDef = registry.getItem(action.itemId);
    if (handIdx < 0 || !itemDef) {
      throw new Error(`找不到手牌道具: ${action.itemId}`);
    }
    if (itemDef.timing !== 'before_roll') {
      throw new Error(`【${itemDef.name}】属于反制卡，会在遭到攻击时自动触发`);
    }

    const targetId = resolveDefaultItemTarget(
      state,
      active,
      itemDef.targetSelector,
      action.targetId,
    );
    const needsOtherTarget =
      itemDef.targetSelector !== 'self' &&
      itemDef.targetSelector !== 'current_node' &&
      itemDef.targetSelector !== 'all_players';
    if (needsOtherTarget && !targetId) {
      throw new Error(`【${itemDef.name}】当前没有可用的目标对象`);
    }

    active.hand.splice(handIdx, 1);
    active.stats.itemsUsed += 1;

    executeEffects(state, itemDef.effects, {
      turnOwnerId: active.id,
      actorId: active.id,
      targetId,
      diceOverrideChoice: action.diceValue,
      sourceName: itemDef.name,
      sourceCategory: 'item',
      dramaScore: itemDef.dramaScore,
      tags: ['item_use', itemDef.id],
      rng,
      registry,
      turnEvents,
      runtimeFlags,
    });

    if (runtimeFlags.overrideDiceValue !== null) {
      active.pendingDiceOverride = runtimeFlags.overrideDiceValue;
      pushLedgerRecord(state, turnEvents, {
        turnOwnerId: active.id,
        actorId: active.id,
        targetIds: [],
        category: 'item',
        summary: `🎲 ${active.name} 激活【${itemDef.name}】，本回合掷骰锁定为 ${runtimeFlags.overrideDiceValue} 点！`,
        coinDeltas: {},
        starDeltas: {},
        dramaScore: itemDef.dramaScore,
        tags: ['item_use', itemDef.id],
      });
    }
    if (runtimeFlags.extraDiceCount > 0) {
      active.pendingExtraDice += runtimeFlags.extraDiceCount;
      pushLedgerRecord(state, turnEvents, {
        turnOwnerId: active.id,
        actorId: active.id,
        targetIds: [],
        category: 'item',
        summary: `⚡ ${active.name} 激活【${itemDef.name}】，本回合额外多掷 ${runtimeFlags.extraDiceCount} 颗骰子！`,
        coinDeltas: {},
        starDeltas: {},
        dramaScore: itemDef.dramaScore,
        tags: ['item_use', itemDef.id],
      });
    }
  }

  for (const p of state.players) {
    applyBailoutIfNeeded(state, p.id, turnEvents, {
      rng,
      registry,
      runtimeFlags,
    });
  }

  state.standings = computeStandings(state);
  state.rngState = rng.state;
  return {
    state,
    turnEvents,
    itemId: action.kind === 'use_item' ? action.itemId : undefined,
  };
}

export function stepTurn(
  prevState: GameState,
  decision: TurnDecision = {},
  registry: ContentRegistry = getDefaultRegistry(),
): StepTurnResult {
  if (prevState.status === 'finished') {
    throw new Error('Cannot stepTurn on a finished game');
  }

  const state: GameState = normalizeLegacyState(structuredClone(prevState));
  const rng: RngCursor = { state: state.rngState };
  const turnEvents: CausalRecord[] = [];
  const runtimeFlags: TurnRuntimeFlags = {
    overrideDiceValue: null,
    extraDiceCount: 0,
    bailedOutThisTurn: new Set<string>(),
  };

  updateMoonPhaseAndRoundSetup(state, turnEvents, rng, registry);

  const player = state.players[state.currentPlayerIndex];
  const turnOwnerId = player.id;

  // Expire outdated modifiers
  player.modifiers = player.modifiers.filter(
    (m) => m.expiresAfterRound >= state.round,
  );

  // Jinx spirit turn-start drain
  const jinxMod = player.modifiers.find((m) => m.kind === 'jinx_spirit');
  if (jinxMod) {
    const drain = Math.min(player.coins, Math.round(jinxMod.value));
    player.coins -= drain;
    if (drain > 0) {
      pushLedgerRecord(state, turnEvents, {
        turnOwnerId,
        actorId: player.id,
        targetIds: [],
        category: 'event',
        summary: `👻 小衰神缠着 ${player.name} 撒娇要零花钱（-${drain} 月币）！`,
        coinDeltas: { [player.id]: -drain },
        starDeltas: {},
        dramaScore: 62,
        tags: ['jinx_drain'],
      });
    }
  }

  const startCoins = player.coins;
  const startStars = player.stars;
  let boughtPropertyThisTurn = false;

  if (decision.flagIntent) {
    player.activeFlag = {
      kind: decision.flagIntent,
      boastLine: decision.openingLine ?? '',
      round: state.round,
      startCoins,
      startStars,
    };
  } else {
    player.activeFlag = null;
  }

  // 1. Pre-roll social actions (voluntary divorce / marriage) or item usage
  if (decision.voluntaryDivorce && player.partnerId) {
    executeDivorce(state, player.id, false, '自愿离婚', turnEvents);
  } else if (
    decision.voluntaryMarriageTargetId &&
    !player.partnerId &&
    state.config.enableMarriage
  ) {
    executeMarriage(
      state,
      player.id,
      decision.voluntaryMarriageTargetId,
      '星月求婚',
      turnEvents,
    );
  }

  if (decision.useItemId) {
    const handIdx = player.hand.indexOf(decision.useItemId);
    const itemDef = registry.getItem(decision.useItemId);
    if (handIdx >= 0 && itemDef && itemDef.timing === 'before_roll') {
      const targetId = resolveDefaultItemTarget(
        state,
        player,
        itemDef.targetSelector,
        decision.itemTargetId,
      );
      const needsOtherTarget =
        itemDef.targetSelector !== 'self' &&
        itemDef.targetSelector !== 'current_node' &&
        itemDef.targetSelector !== 'all_players';

      if (!needsOtherTarget || targetId) {
        player.hand.splice(handIdx, 1);
        player.stats.itemsUsed += 1;
        executeEffects(state, itemDef.effects, {
          turnOwnerId,
          actorId: player.id,
          targetId,
          diceOverrideChoice: decision.itemDiceValue,
          sourceName: itemDef.name,
          sourceCategory: 'item',
          dramaScore: itemDef.dramaScore,
          tags: ['item_use', itemDef.id],
          rng,
          registry,
          turnEvents,
          runtimeFlags,
        });
      }
    }
  }

  // 2. Roll dice (consume pre-roll pending buffs as well as inline overrides)
  const effectiveOverride =
    runtimeFlags.overrideDiceValue ?? player.pendingDiceOverride;
  const effectiveExtraDice =
    runtimeFlags.extraDiceCount + player.pendingExtraDice;
  player.pendingDiceOverride = null;
  player.pendingExtraDice = 0;

  const diceRolls: number[] = [];
  if (effectiveOverride !== null) {
    diceRolls.push(effectiveOverride);
  } else {
    const baseDiceCount = state.config.diceMode === '2d6' ? 2 : 1;
    const sides = state.config.diceMode === '1d8' ? 8 : 6;
    const totalDice = baseDiceCount + effectiveExtraDice;
    for (let d = 0; d < totalDice; d++) {
      diceRolls.push(nextInt(rng, 1, sides));
    }
  }
  const rollTotal = diceRolls.reduce((a, b) => a + b, 0);

  pushLedgerRecord(state, turnEvents, {
    turnOwnerId,
    actorId: player.id,
    targetIds: [],
    category: 'dice',
    summary: `${player.name} 掷出了 ${diceRolls.join(' + ')} = ${rollTotal} 点。`,
    coinDeltas: {},
    starDeltas: {},
    dramaScore: 20,
    tags: ['dice'],
  });

  // 3. Step-by-step movement
  const pathNodeIds: string[] = [player.nodeId];
  let stepsLeft = rollTotal;
  while (stepsLeft > 0) {
    const currNode = state.board.nodes[player.nodeId];
    let nextNodeId = currNode.nextIds[0];
    if (currNode.nextIds.length > 1) {
      const chosen = decision.branchChoices?.[currNode.id];
      if (chosen && currNode.nextIds.includes(chosen)) {
        nextNodeId = chosen;
      } else if (state.starAltarNodeId) {
        nextNodeId = computeNextBranchToward(
          state.board,
          currNode.id,
          state.starAltarNodeId,
        );
      }
    }

    player.nodeId = nextNodeId;
    pathNodeIds.push(nextNodeId);
    stepsLeft -= 1;

    // Contagious Jinx Spirit transfer when passing/meeting another player
    const activeJinxIdx = player.modifiers.findIndex(
      (m) => m.kind === 'jinx_spirit',
    );
    if (activeJinxIdx >= 0) {
      const victim = state.players.find(
        (other) =>
          other.id !== player.id &&
          other.nodeId === player.nodeId &&
          !other.modifiers.some((m) => m.kind === 'jinx_spirit'),
      );
      if (victim) {
        const [jinx] = player.modifiers.splice(activeJinxIdx, 1);
        victim.modifiers.push(jinx);
        adjustGrudge(state, victim.id, player.id, 18);
        pushLedgerRecord(state, turnEvents, {
          turnOwnerId,
          actorId: player.id,
          targetIds: [victim.id],
          category: 'event',
          summary: `👻 擦肩甩锅！${player.name} 把【小衰神】顺手传染给了「${state.board.nodes[player.nodeId].name}」的 ${victim.name}！`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: 86,
          tags: ['jinx_transfer'],
        });
      }
    }

    // Pass Start bonus
    if (player.nodeId === state.board.startNodeId) {
      const bonus = Math.round(
        state.config.lapBonus * getCoinMultiplier(state, player),
      );
      player.coins += bonus;
      pushLedgerRecord(state, turnEvents, {
        turnOwnerId,
        actorId: player.id,
        targetIds: [],
        category: 'lap',
        summary: `${player.name} 经过起点，领取星月津贴 +${bonus} 月币！`,
        coinDeltas: { [player.id]: bonus },
        starDeltas: {},
        dramaScore: 30,
        tags: ['lap_bonus'],
      });
    }

    // Check traps on this node (only non-owner triggers)
    const trapIdx = state.traps.findIndex(
      (t) => t.nodeId === player.nodeId && t.ownerId !== player.id,
    );
    if (trapIdx >= 0) {
      const [trap] = state.traps.splice(trapIdx, 1);
      const trapOwner = getPlayer(state, trap.ownerId);
      trapOwner.stats.trapsTriggeredByOthers += 1;

      if (trap.trapType === 'roadblock') {
        stepsLeft = 0;
        adjustGrudge(state, player.id, trapOwner.id, 20);
        pushLedgerRecord(state, turnEvents, {
          turnOwnerId,
          actorId: player.id,
          targetIds: [trapOwner.id],
          category: 'trap',
          summary: `${player.name} 一脚撞上 ${trapOwner.name} 放的【月影路障】，被迫就地停步！`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: 80,
          tags: ['trap_roadblock'],
        });
      } else {
        const lost = Math.min(player.coins, trap.amount);
        player.coins -= lost;
        adjustGrudge(state, player.id, trapOwner.id, 25);
        pushLedgerRecord(state, turnEvents, {
          turnOwnerId,
          actorId: player.id,
          targetIds: [trapOwner.id],
          category: 'trap',
          summary: `${player.name} 踩中了 ${trapOwner.name} 埋的【星尘暗雷】，炸掉 ${lost} 月币！`,
          coinDeltas: { [player.id]: -lost },
          starDeltas: {},
          dramaScore: 84,
          tags: ['trap_mine'],
        });
      }
    }

    // Pass-by Star Altar (star_rush)
    if (
      state.config.mode === 'star_rush' &&
      player.nodeId === state.starAltarNodeId &&
      player.coins >= state.config.starCost &&
      decision.buyStarIfAffordable !== false
    ) {
      player.coins -= state.config.starCost;
      player.stars += 1;
      player.stats.starsBought += 1;
      const nextAltar = pickNextStarAltarNode(state, player.nodeId, rng);
      state.starAltarNodeId = nextAltar;
      pushLedgerRecord(state, turnEvents, {
        turnOwnerId,
        actorId: player.id,
        targetIds: [],
        category: 'star',
        summary: `⭐ ${player.name} 在摘星台花 ${state.config.starCost} 月币摘得 1 颗星辉！摘星台随后瞬移至「${state.board.nodes[nextAltar].name}」！`,
        coinDeltas: { [player.id]: -state.config.starCost },
        starDeltas: { [player.id]: 1 },
        dramaScore: 88,
        tags: ['buy_star'],
      });
    }

    // Pass-by Shop
    const stepNode = state.board.nodes[player.nodeId];
    if (
      stepNode.tileType === 'shop' &&
      decision.buyShopItemId &&
      player.hand.length < state.config.maxHandSize
    ) {
      const shopItem = registry.getItem(decision.buyShopItemId);
      if (shopItem && player.coins >= shopItem.shopCost) {
        player.coins -= shopItem.shopCost;
        player.hand.push(shopItem.id);
        pushLedgerRecord(state, turnEvents, {
          turnOwnerId,
          actorId: player.id,
          targetIds: [],
          category: 'item',
          summary: `${player.name} 路过「${stepNode.name}」，花 ${shopItem.shopCost} 月币购入【${shopItem.name}】。`,
          coinDeltas: { [player.id]: -shopItem.shopCost },
          starDeltas: {},
          dramaScore: 28,
          tags: ['shop_buy', shopItem.id],
        });
      }
    }
  }

  // 4. Resolve landing tile
  const landNode = state.board.nodes[player.nodeId];
  switch (landNode.tileType) {
    case 'property': {
      const price = landNode.price ?? 120;
      const baseRent = landNode.baseRent ?? 45;
      if (landNode.ownerId === null) {
        if (
          decision.buyOrUpgradeProperty !== false &&
          player.coins >= price
        ) {
          player.coins -= price;
          landNode.ownerId = player.id;
          landNode.level = 1;
          boughtPropertyThisTurn = true;
          pushLedgerRecord(state, turnEvents, {
            turnOwnerId,
            actorId: player.id,
            targetIds: [],
            category: 'property',
            summary: `${player.name} 买下了「${landNode.name}」（${price} 月币）。`,
            coinDeltas: { [player.id]: -price },
            starDeltas: {},
            dramaScore: 35,
            tags: ['buy_property'],
          });
        }
      } else if (landNode.ownerId === player.id) {
        if (
          state.config.mode === 'star_tycoon' &&
          landNode.level < 3 &&
          decision.buyOrUpgradeProperty !== false
        ) {
          const upgradeCost = Math.round(price * 0.6);
          if (player.coins >= upgradeCost) {
            player.coins -= upgradeCost;
            landNode.level += 1;
            boughtPropertyThisTurn = true;
            pushLedgerRecord(state, turnEvents, {
              turnOwnerId,
              actorId: player.id,
              targetIds: [],
              category: 'property',
              summary: `${player.name} 将「${landNode.name}」扩建为 Lv${landNode.level} 星塔！`,
              coinDeltas: { [player.id]: -upgradeCost },
              starDeltas: {},
              dramaScore: 42,
              tags: ['upgrade_property'],
            });
          }
        }
      } else {
        const owner = getPlayer(state, landNode.ownerId);
        if (owner.partnerIds.includes(player.id)) {
          owner.stats.rentWaivedForPartner += 1;
          adjustGrudge(state, player.id, owner.id, -8);
          pushLedgerRecord(state, turnEvents, {
            turnOwnerId,
            actorId: player.id,
            targetIds: [owner.id],
            category: 'rent',
            summary: `💞 ${player.name} 踩到伴侣 ${owner.name} 的「${landNode.name}」，婚内过路费全免！`,
            coinDeltas: {},
            starDeltas: {},
            dramaScore: 52,
            tags: ['partner_rent_free'],
          });
        } else {
          const shieldIdx = player.modifiers.findIndex(
            (m) => m.kind === 'rent_shield',
          );
          if (shieldIdx >= 0) {
            player.modifiers.splice(shieldIdx, 1);
            pushLedgerRecord(state, turnEvents, {
              turnOwnerId,
              actorId: player.id,
              targetIds: [owner.id],
              category: 'rent',
              summary: `${player.name} 消耗免租护盾，免除了向 ${owner.name} 支付「${landNode.name}」的过路费！`,
              coinDeltas: {},
              starDeltas: {},
              dramaScore: 62,
              tags: ['rent_shielded'],
            });
          } else {
            const levelMult =
              landNode.level <= 1 ? 1 : landNode.level === 2 ? 1.75 : 2.6;
            const zoneMult = ownerHasFullZone(state, owner.id, landNode.zone)
              ? 1.55
              : 1;
            const tideMult =
              state.moonPhase === 'full_moon_tide' &&
              state.config.mode === 'star_tycoon'
                ? 1.25
                : 1;
            const due = Math.round(baseRent * levelMult * zoneMult * tideMult);
            const paid = Math.min(player.coins, due);
            player.coins -= paid;
            owner.coins += paid;
            player.stats.rentPaid += paid;
            owner.stats.rentCollected += paid;
            adjustGrudge(state, player.id, owner.id, Math.round(paid / 12));

            pushLedgerRecord(state, turnEvents, {
              turnOwnerId,
              actorId: player.id,
              targetIds: [owner.id],
              category: 'rent',
              summary: `${player.name} 踩中 ${owner.name} 的「${landNode.name}」，含泪缴租 ${paid} 月币。`,
              coinDeltas: { [player.id]: -paid, [owner.id]: paid },
              starDeltas: {},
              dramaScore: paid >= 90 ? 78 : 48,
              tags: ['rent_paid'],
            });
          }
        }
      }
      break;
    }

    case 'matchmaker': {
      if (state.config.enableMarriage) {
        executeNearestMarriage(
          state,
          player.id,
          landNode.name,
          turnEvents,
          decision.matchmakerProposeTargetId
            ? [decision.matchmakerProposeTargetId]
            : undefined,
          { respectCooldown: false },
        );
      }
      break;
    }

    case 'coin_bonus': {
      const gain = Math.round(
        (landNode.baseAmount ?? 60) * getCoinMultiplier(state, player),
      );
      player.coins += gain;
      pushLedgerRecord(state, turnEvents, {
        turnOwnerId,
        actorId: player.id,
        targetIds: [],
        category: 'event',
        summary: `${player.name} 在「${landNode.name}」捡到了 +${gain} 月币！`,
        coinDeltas: { [player.id]: gain },
        starDeltas: {},
        dramaScore: 36,
        tags: ['coin_bonus'],
      });
      break;
    }

    case 'coin_loss':
    case 'tax': {
      const loss = Math.min(player.coins, landNode.baseAmount ?? 40);
      player.coins -= loss;
      pushLedgerRecord(state, turnEvents, {
        turnOwnerId,
        actorId: player.id,
        targetIds: [],
        category: 'event',
        summary: `${player.name} 踩进「${landNode.name}」，损失了 ${loss} 月币。`,
        coinDeltas: { [player.id]: -loss },
        starDeltas: {},
        dramaScore: 54,
        tags: [landNode.tileType],
      });
      break;
    }

    case 'item_gain': {
      const itemId = giveRandomItemToPlayer(state, player, rng, registry);
      if (itemId) {
        const item = registry.getItem(itemId);
        pushLedgerRecord(state, turnEvents, {
          turnOwnerId,
          actorId: player.id,
          targetIds: [],
          category: 'item',
          summary: `${player.name} 在「${landNode.name}」开启补给，摸到了【${item?.name ?? itemId}】！`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: 42,
          tags: ['item_gain', itemId],
        });
      }
      break;
    }

    case 'portal': {
      if (landNode.portalTargetId && state.board.nodes[landNode.portalTargetId]) {
        const dest = state.board.nodes[landNode.portalTargetId];
        player.nodeId = dest.id;
        pathNodeIds.push(dest.id);
        pushLedgerRecord(state, turnEvents, {
          turnOwnerId,
          actorId: player.id,
          targetIds: [],
          category: 'event',
          summary: `🌀 ${player.name} 踏入「${landNode.name}」，瞬间折跃至「${dest.name}」！`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: 56,
          tags: ['portal'],
        });
      }
      break;
    }

    case 'event': {
      const allEvents = registry.listEvents();
      const activeTagSet = new Set(state.worldTags.map((w) => w.tag));
      const eligible = allEvents
        .filter((ev) => {
          if (ev.scope === 'moon_tide' && state.moonPhase !== 'full_moon_tide') {
            return false;
          }
          if (ev.requiresWorldTag && !activeTagSet.has(ev.requiresWorldTag)) {
            return false;
          }
          return true;
        })
        .map((ev) => {
          let w = ev.weight;
          if (ev.boostWorldTag && activeTagSet.has(ev.boostWorldTag.tag)) {
            w *= ev.boostWorldTag.multiplier;
          }
          return { ...ev, weight: w };
        });

      if (eligible.length > 0) {
        const picked = weightedPick(rng, eligible);
        const richestOther = [...state.players]
          .filter((p) => p.id !== player.id)
          .sort((a, b) => b.coins - a.coins)[0];
        executeEffects(state, picked.effects, {
          turnOwnerId,
          actorId: player.id,
          targetId: richestOther?.id ?? null,
          sourceName: picked.title,
          sourceCategory: 'event',
          dramaScore: picked.dramaScore,
          tags: [
            'random_event',
            picked.id,
            ...(picked.showPopup ? ['show_popup'] : []),
            ...(picked.requiresWorldTag ? ['chain_followup'] : []),
          ],
          rng,
          registry,
          turnEvents,
          runtimeFlags,
        });

        if (picked.clearsWorldTag) {
          clearWorldTag(state, picked.clearsWorldTag);
        }
        if (picked.setsWorldTag) {
          addWorldTag(
            state,
            picked.setsWorldTag.tag,
            picked.setsWorldTag.label,
            picked.setsWorldTag.durationRounds,
            player.id,
          );
        }
      }
      break;
    }

    case 'start':
    case 'shop':
    case 'junction':
      break;
  }

  // 5. Flag Karma Detector
  if (player.activeFlag) {
    let backfired = false;
    if (player.activeFlag.kind === 'high_roll') {
      backfired =
        state.config.diceMode === '2d6' ? rollTotal <= 4 : rollTotal <= 2;
    } else if (player.activeFlag.kind === 'get_star') {
      backfired = player.stars <= startStars;
    } else if (player.activeFlag.kind === 'safe_turn') {
      backfired =
        player.coins < startCoins &&
        player.stars <= startStars &&
        !boughtPropertyThisTurn;
    }
    if (backfired) {
      player.stats.flagsBackfired += 1;
      pushLedgerRecord(state, turnEvents, {
        turnOwnerId,
        actorId: player.id,
        targetIds: [],
        category: 'flag_backfire',
        summary: `💥 Flag 现场翻车！${player.name} 刚夸下海口结果当场打脸！`,
        coinDeltas: {},
        starDeltas: {},
        dramaScore: 92,
        tags: ['flag_backfire', player.activeFlag.kind],
      });
    }
  }

  // 6. No-Elimination Bailout Guard for all players
  for (const p of state.players) {
    applyBailoutIfNeeded(state, p.id, turnEvents, {
      rng,
      registry,
      runtimeFlags,
    });
  }

  // 7. Victory check & Turn Advance
  state.standings = computeStandings(state);

  if (
    state.config.mode === 'star_rush' &&
    player.stars >= state.config.targetStars
  ) {
    state.status = 'finished';
    state.winnerId = player.id;
    state.winReason = `${player.name} 率先集齐 ${player.stars} 颗星辉夺冠！`;
  } else if (
    state.config.mode === 'star_tycoon' &&
    calcNetWorth(state, player) >= state.config.targetNetWorth
  ) {
    state.status = 'finished';
    state.winnerId = player.id;
    state.winReason = `${player.name} 净资产突破 ${state.config.targetNetWorth} 月币登顶星城大亨！`;
  } else {
    const nextIdx = (state.currentPlayerIndex + 1) % state.players.length;
    if (nextIdx === 0) {
      if (state.round >= state.config.maxRounds) {
        state.status = 'finished';
        const champion = state.standings[0];
        state.winnerId = champion.playerId;
        state.winReason =
          state.config.mode === 'star_rush'
            ? `打满 ${state.config.maxRounds} 轮！${champion.name} 以 ${champion.stars} 星 ${champion.netWorth} 净资产胜出！`
            : `打满 ${state.config.maxRounds} 轮！${champion.name} 以 ${champion.netWorth} 净资产称霸星城！`;
      } else {
        state.round += 1;
      }
    }
    state.currentPlayerIndex = nextIdx;
  }

  if (state.status === 'finished') {
    pushLedgerRecord(state, turnEvents, {
      turnOwnerId,
      actorId: state.winnerId!,
      targetIds: [],
      category: 'game_end',
      summary: `🏆 对局结束：${state.winReason}`,
      coinDeltas: {},
      starDeltas: {},
      dramaScore: 100,
      tags: ['game_end'],
    });
  }

  state.rngState = rng.state;
  return { state, turnEvents, diceRolls, rollTotal, pathNodeIds };
}

export function getPlayerView(
  rawState: GameState,
  viewerId: string,
): PlayerPublicView {
  const state = normalizeLegacyState(structuredClone(rawState));
  const players: PlayerPublicSummary[] = state.players.map((p) => {
    let topGrudgeName: string | null = null;
    let topGrudgeValue = 0;
    for (const [otherId, val] of Object.entries(p.grudges)) {
      if (val > topGrudgeValue) {
        const other = state.players.find((x) => x.id === otherId);
        if (other) {
          topGrudgeValue = val;
          topGrudgeName = other.name;
        }
      }
    }
    return {
      id: p.id,
      name: p.name,
      isHuman: p.isHuman,
      companionId: p.companionId,
      color: p.color,
      nodeId: p.nodeId,
      coins: p.coins,
      stars: p.stars,
      netWorth: calcNetWorth(state, p),
      handCount: p.hand.length,
      hand: p.id === viewerId ? [...p.hand] : null,
      partnerId: p.partnerId,
      partnerIds: [...p.partnerIds],
      marriageCooldownUntilRound: p.marriageCooldownUntilRound,
      pendingDiceOverride: p.id === viewerId ? p.pendingDiceOverride : null,
      pendingExtraDice: p.id === viewerId ? p.pendingExtraDice : 0,
      topGrudgeName,
      topGrudgeValue,
      modifiers: [...p.modifiers],
      stats: { ...p.stats },
    };
  });

  const visibleTraps = state.traps.filter(
    (t) => t.trapType === 'roadblock' || t.ownerId === viewerId,
  );

  return {
    gameId: state.gameId,
    viewerId,
    config: state.config,
    board: state.board,
    players,
    marriages: [...state.marriages],
    worldTags: [...state.worldTags],
    lotteryPot: state.lotteryPot,
    currentPlayerIndex: state.currentPlayerIndex,
    round: state.round,
    moonPhase: state.moonPhase,
    starAltarNodeId: state.starAltarNodeId,
    visibleTraps,
    recentLedger: state.ledger.slice(-25),
    status: state.status,
    winnerId: state.winnerId,
    winReason: state.winReason,
    standings: state.standings,
  };
}
