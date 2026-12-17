import type {
  CausalCategory,
  CausalRecord,
  EffectOp,
  GameState,
  MarriageGroup,
  PlayerState,
} from '../../shared/types';
import { computePositionFallbackRandomNode } from './board-helpers';
import { findNearestOtherPlayerIds } from './board-composer';
import type { ContentRegistry } from './content-registry';
import { nextInt, pickOne, type RngCursor } from './rng';

export interface TurnRuntimeFlags {
  overrideDiceValue: number | null;
  extraDiceCount: number;
  bailedOutThisTurn: Set<string>;
}

export interface EffectContext {
  turnOwnerId: string;
  actorId: string;
  targetId?: string | null;
  diceOverrideChoice?: number | null;
  sourceName: string;
  sourceCategory: CausalCategory;
  dramaScore: number;
  tags?: string[];
  rng: RngCursor;
  registry: ContentRegistry;
  turnEvents: CausalRecord[];
  runtimeFlags: TurnRuntimeFlags;
}

export function getMaxDiceForMode(diceMode: GameState['config']['diceMode']): number {
  if (diceMode === '2d6') return 12;
  if (diceMode === '1d8') return 8;
  return 6;
}

export function getPlayer(state: GameState, playerId: string): PlayerState {
  const found = state.players.find((p) => p.id === playerId);
  if (!found) {
    throw new Error(`Player not found: ${playerId}`);
  }
  return found;
}

export function nextRecordId(state: GameState): string {
  state.seq += 1;
  return `rec_${state.round}_${state.seq}`;
}

export function pushLedgerRecord(
  state: GameState,
  turnEvents: CausalRecord[],
  record: Omit<CausalRecord, 'id' | 'round'>,
): CausalRecord {
  const full: CausalRecord = {
    id: nextRecordId(state),
    round: state.round,
    ...record,
  };
  state.ledger.push(full);
  turnEvents.push(full);
  return full;
}

export function adjustGrudge(
  state: GameState,
  viewerId: string,
  otherId: string,
  delta: number,
): void {
  if (viewerId === otherId) return;
  const viewer = state.players.find((p) => p.id === viewerId);
  if (!viewer) return;
  const curr = viewer.grudges[otherId] ?? 0;
  viewer.grudges[otherId] = Math.max(-100, Math.min(200, curr + delta));
}

export function addWorldTag(
  state: GameState,
  tag: string,
  label: string,
  durationRounds: number,
  actorId?: string,
): void {
  const existing = state.worldTags.find((w) => w.tag === tag);
  const expiresAfterRound = state.round + Math.max(1, durationRounds) - 1;
  if (existing) {
    existing.label = label;
    existing.expiresAfterRound = Math.max(existing.expiresAfterRound, expiresAfterRound);
    if (actorId) existing.actorId = actorId;
  } else {
    state.worldTags.push({ tag, label, expiresAfterRound, actorId });
  }
}

export function clearWorldTag(state: GameState, tag: string): void {
  state.worldTags = state.worldTags.filter((w) => w.tag !== tag);
}

export function syncPartnerFields(state: GameState): void {
  for (const p of state.players) {
    p.partnerIds = [];
    p.partnerId = null;
  }
  state.marriages = state.marriages.filter((m) => m.memberIds.length >= 2);
  for (const group of state.marriages) {
    for (const id of group.memberIds) {
      const p = state.players.find((x) => x.id === id);
      if (!p) continue;
      p.partnerIds = group.memberIds.filter((x) => x !== id);
      p.partnerId = p.partnerIds[0] ?? null;
    }
  }
}

export function getCoinMultiplier(state: GameState, player: PlayerState): number {
  let mult = state.moonPhase === 'full_moon_tide' ? 1.5 : 1;
  for (const mod of player.modifiers) {
    if (mod.kind === 'coin_multiplier') {
      mult *= mod.value;
    }
  }
  return mult;
}

export function giveRandomItemToPlayer(
  state: GameState,
  player: PlayerState,
  rng: RngCursor,
  registry: ContentRegistry,
  category?: string,
): string | null {
  if (player.hand.length >= state.config.maxHandSize) return null;
  let pool = registry.listItems();
  if (!state.config.enableMarriage) {
    pool = pool.filter(
      (i) => i.id !== 'marriage_contract' && i.id !== 'divorce_decree',
    );
  }
  if (category) {
    const filtered = pool.filter((i) => i.category === category);
    if (filtered.length > 0) pool = filtered;
  }
  if (pool.length === 0) return null;
  const picked = pickOne(rng, pool);
  player.hand.push(picked.id);
  return picked.id;
}

function tryInterceptCounter(
  state: GameState,
  actor: PlayerState,
  target: PlayerState,
  ctx: EffectContext,
): 'none' | 'shield' | 'reflect' {
  if (actor.id === target.id) return 'none';

  const reflectIdx = target.hand.findIndex((id) => {
    const item = ctx.registry.getItem(id);
    return item?.timing === 'counter' && item.counterKind === 'reflect';
  });
  if (reflectIdx >= 0) {
    const [cardId] = target.hand.splice(reflectIdx, 1);
    const card = ctx.registry.getItem(cardId);
    adjustGrudge(state, target.id, actor.id, 10);
    adjustGrudge(state, actor.id, target.id, 20);
    pushLedgerRecord(state, ctx.turnEvents, {
      turnOwnerId: ctx.turnOwnerId,
      actorId: target.id,
      targetIds: [actor.id],
      category: 'item',
      summary: `${target.name} 亮出【${card?.name ?? cardId}】，把 ${actor.name} 的「${ctx.sourceName}」原样反弹回去！`,
      coinDeltas: {},
      starDeltas: {},
      dramaScore: 94,
      tags: ['counter_reflect', cardId],
    });
    return 'reflect';
  }

  const shieldIdx = target.hand.findIndex((id) => {
    const item = ctx.registry.getItem(id);
    return item?.timing === 'counter' && item.counterKind === 'shield';
  });
  if (shieldIdx >= 0) {
    const [cardId] = target.hand.splice(shieldIdx, 1);
    const card = ctx.registry.getItem(cardId);
    pushLedgerRecord(state, ctx.turnEvents, {
      turnOwnerId: ctx.turnOwnerId,
      actorId: target.id,
      targetIds: [actor.id],
      category: 'item',
      summary: `${target.name} 触发【${card?.name ?? cardId}】，稳稳挡住了 ${actor.name} 的「${ctx.sourceName}」！`,
      coinDeltas: {},
      starDeltas: {},
      dramaScore: 82,
      tags: ['counter_shield', cardId],
    });
    return 'shield';
  }

  return 'none';
}

export function executeNearestMarriage(
  state: GameState,
  actorId: string,
  sourceName: string,
  turnEvents: CausalRecord[],
  explicitTargetIds?: string[],
  options: { respectCooldown?: boolean; bonusEach?: number } = {},
): boolean {
  if (!state.config.enableMarriage) return false;
  syncPartnerFields(state);

  const actor = getPlayer(state, actorId);
  const rawTargets =
    explicitTargetIds && explicitTargetIds.length > 0
      ? explicitTargetIds.filter((id) => id !== actorId)
      : findNearestOtherPlayerIds(state, actorId, 2);

  const targets = Array.from(new Set(rawTargets)).filter((id) =>
    state.players.some((p) => p.id === id),
  );
  if (targets.length === 0) return false;

  const newMembers = [actorId, ...targets];

  // If respecting cooldown and ALL members are single, enforce cooldown check
  const allSingle = newMembers.every(
    (id) => getPlayer(state, id).partnerIds.length === 0,
  );
  if (
    options.respectCooldown &&
    allSingle &&
    newMembers.some(
      (id) => state.round < getPlayer(state, id).marriageCooldownUntilRound,
    )
  ) {
    return false;
  }

  // Case 1: Already in the exact same marriage group -> sweet anniversary bonus
  const exactSame = state.marriages.find(
    (m) =>
      m.memberIds.length === newMembers.length &&
      newMembers.every((id) => m.memberIds.includes(id)),
  );
  if (exactSame) {
    const bonus = options.bonusEach ?? 35;
    const deltas: Record<string, number> = {};
    for (const id of exactSame.memberIds) {
      getPlayer(state, id).coins += bonus;
      deltas[id] = bonus;
    }
    const names = exactSame.memberIds
      .map((id) => getPlayer(state, id).name)
      .join(' & ');
    pushLedgerRecord(state, turnEvents, {
      turnOwnerId: state.players[state.currentPlayerIndex]?.id ?? actorId,
      actorId,
      targetIds: exactSame.memberIds.filter((id) => id !== actorId),
      category: 'marriage',
      summary: `💞 ${names} 在【${sourceName}】撒了一把狗粮，各得 ${bonus} 月币恩爱津贴！`,
      coinDeltas: deltas,
      starDeltas: {},
      dramaScore: 68,
      tags: ['wedding_bonus'],
    });
    return true;
  }

  // Case 2: Remarry Fault Split for any existing marriage with members left behind
  const faultMult = state.config.remarryFaultShareMultiplier ?? 0.7;
  const remainingMarriages: MarriageGroup[] = [];

  for (const oldGroup of state.marriages) {
    const leavers = oldGroup.memberIds.filter((id) => newMembers.includes(id));
    const stayers = oldGroup.memberIds.filter((id) => !newMembers.includes(id));

    if (leavers.length === 0) {
      remainingMarriages.push(oldGroup);
      continue;
    }

    if (stayers.length === 0) {
      // Expanding an intact existing marriage (e.g. couple A+B inviting C into trio) — no betrayal!
      continue;
    }

    // Betrayal / Remarry Fault Split! Leavers get reduced share (faultMult * equalShare)
    const oldCount = oldGroup.memberIds.length;
    const pooled = oldGroup.memberIds.reduce(
      (sum, id) => sum + getPlayer(state, id).coins,
      0,
    );
    const equalShare = pooled / oldCount;
    const deltas: Record<string, number> = {};

    let leaverTotal = 0;
    for (const lid of leavers) {
      const lp = getPlayer(state, lid);
      const prev = lp.coins;
      const next = Math.floor(equalShare * faultMult);
      lp.coins = next;
      leaverTotal += next;
      deltas[lid] = next - prev;
      lp.stats.divorcesCount += 1;
    }

    const stayerPool = Math.max(0, pooled - leaverTotal);
    const stayerBase = Math.floor(stayerPool / stayers.length);
    let stayerRem = stayerPool - stayerBase * stayers.length;
    for (const sid of stayers) {
      const sp = getPlayer(state, sid);
      const prev = sp.coins;
      const next = stayerBase + (stayerRem > 0 ? 1 : 0);
      if (stayerRem > 0) stayerRem -= 1;
      sp.coins = next;
      deltas[sid] = next - prev;
      sp.stats.divorcesCount += 1;
      for (const lid of leavers) {
        adjustGrudge(state, sid, lid, 50);
      }
    }

    if (stayers.length >= 2) {
      remainingMarriages.push({
        ...oldGroup,
        memberIds: stayers,
      });
    }

    state.lastRemarrierId = leavers[0];
    addWorldTag(
      state,
      'had_remarry',
      `💔 ${getPlayer(state, leavers[0]).name} 移情重婚`,
      4,
      leavers[0],
    );

    const leaverNames = leavers.map((id) => getPlayer(state, id).name).join('、');
    const stayerNames = stayers.map((id) => getPlayer(state, id).name).join('、');
    pushLedgerRecord(state, turnEvents, {
      turnOwnerId: state.players[state.currentPlayerIndex]?.id ?? actorId,
      actorId: leavers[0],
      targetIds: stayers,
      category: 'divorce',
      summary: `💥 移情重婚爆发！${leaverNames} 转投新欢，原配 ${stayerNames} 狠狠多分家产（重婚方少分，仅留 ${Math.round(faultMult * 50)}% 份额）！`,
      coinDeltas: deltas,
      starDeltas: {},
      dramaScore: 99,
      tags: ['remarry_breakup', 'fault_split'],
    });
  }

  state.marriages = remainingMarriages;

  // Also absorb any existing marriage whose all members are inside newMembers
  // (already skipped above when stayers.length === 0)
  const newGroup: MarriageGroup = {
    id: `mar_${state.round}_${++state.seq}`,
    memberIds: newMembers,
    formedRound: state.round,
  };
  state.marriages.push(newGroup);
  syncPartnerFields(state);

  // Collect Wedding Gifts from non-members
  const canCollectGifts = newMembers.some(
    (id) =>
      getPlayer(state, id).weddingGiftsReceived <
      state.config.maxWeddingGiftsPerPlayer,
  );
  const coinDeltas: Record<string, number> = {};
  let giftPool = 0;

  if (canCollectGifts) {
    for (const guest of state.players) {
      if (newMembers.includes(guest.id)) continue;
      const gift = Math.min(guest.coins, state.config.weddingGiftPerGuest);
      if (gift > 0) {
        guest.coins -= gift;
        giftPool += gift;
        coinDeltas[guest.id] = (coinDeltas[guest.id] ?? 0) - gift;
      }
    }
    const baseShare = Math.floor(giftPool / newMembers.length);
    let rem = giftPool - baseShare * newMembers.length;
    for (const mid of newMembers) {
      const mp = getPlayer(state, mid);
      const share = baseShare + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      mp.coins += share;
      coinDeltas[mid] = share;
      mp.weddingGiftsReceived += 1;
      mp.stats.weddingGiftsCollected += share;
    }
  }

  for (const id of newMembers) {
    const mp = getPlayer(state, id);
    mp.stats.marriagesCount += 1;
    for (const otherId of newMembers) {
      if (id !== otherId) {
        adjustGrudge(state, id, otherId, -20);
      }
    }
  }

  const isTrio = newMembers.length >= 3;
  addWorldTag(
    state,
    'had_marriage',
    `💍 星月婚约热议`,
    4,
    actorId,
  );
  if (isTrio) {
    addWorldTag(state, 'had_trio_marriage', `💞 三人星月婚约`, 5, actorId);
  }

  const memberNames = newMembers.map((id) => getPlayer(state, id).name).join(' × ');
  pushLedgerRecord(state, turnEvents, {
    turnOwnerId: state.players[state.currentPlayerIndex]?.id ?? actorId,
    actorId,
    targetIds: targets,
    category: 'marriage',
    summary: isTrio
      ? `💞 天降奇缘！【${sourceName}】触发三人结婚！${memberNames} 共同结成星月奇缘，全桌随礼 ${giftPool} 月币！`
      : canCollectGifts
        ? `💍 ${memberNames} 经【${sourceName}】缔结星月婚约！全桌随礼共 ${giftPool} 月币，婚内互免过路费！`
        : `💍 ${memberNames} 经【${sourceName}】结成星月婚约（礼金达上限，婚内互免过路费）。`,
    coinDeltas,
    starDeltas: {},
    dramaScore: isTrio ? 96 : 90,
    tags: isTrio
      ? ['marriage', 'trio_marriage', canCollectGifts ? 'wedding_gifts' : 'no_gifts_cap']
      : ['marriage', canCollectGifts ? 'wedding_gifts' : 'no_gifts_cap'],
  });

  return true;
}

export function executeMarriage(
  state: GameState,
  proposerId: string,
  targetId: string,
  sourceName: string,
  turnEvents: CausalRecord[],
): boolean {
  return executeNearestMarriage(
    state,
    proposerId,
    sourceName,
    turnEvents,
    [targetId],
    { respectCooldown: true },
  );
}

export function executeDivorce(
  state: GameState,
  initiatorId: string,
  forcedByThirdParty: boolean,
  sourceName: string,
  turnEvents: CausalRecord[],
  preferredCouplePlayerId?: string | null,
): boolean {
  if (!state.config.enableMarriage) return false;
  syncPartnerFields(state);

  let groupIdx = -1;
  if (!forcedByThirdParty) {
    groupIdx = state.marriages.findIndex((m) =>
      m.memberIds.includes(initiatorId),
    );
  } else {
    if (preferredCouplePlayerId) {
      groupIdx = state.marriages.findIndex((m) =>
        m.memberIds.includes(preferredCouplePlayerId),
      );
    }
    if (groupIdx < 0) {
      groupIdx = state.marriages.length > 0 ? 0 : -1;
    }
  }
  if (groupIdx < 0) return false;

  const [group] = state.marriages.splice(groupIdx, 1);
  const members = group.memberIds.map((id) => getPlayer(state, id));
  const pooled = members.reduce((sum, m) => sum + m.coins, 0);
  const baseShare = Math.floor(pooled / members.length);
  let rem = pooled - baseShare * members.length;

  const coinDeltas: Record<string, number> = {};
  const cooldownUntil = state.round + state.config.marriageCooldownRounds;

  for (const m of members) {
    const prev = m.coins;
    const share = baseShare + (rem > 0 ? 1 : 0);
    if (rem > 0) rem -= 1;
    m.coins = share;
    coinDeltas[m.id] = share - prev;
    m.marriageCooldownUntilRound = cooldownUntil;
    m.stats.divorcesCount += 1;

    if (!forcedByThirdParty && m.id !== initiatorId) {
      adjustGrudge(state, m.id, initiatorId, 28);
    } else if (forcedByThirdParty && m.id !== initiatorId) {
      adjustGrudge(state, m.id, initiatorId, 32);
    }
  }

  syncPartnerFields(state);
  addWorldTag(state, 'had_divorce', '📜 和平分家风潮', 4, initiatorId);

  const memberNames = members.map((m) => m.name).join('、');
  const initiator = getPlayer(state, initiatorId);
  const summary = forcedByThirdParty
    ? `📜 ${initiator.name} 祭出【${sourceName}】拆散 ${memberNames}！所有人现金 ${pooled} 正常平均分（每人 ${baseShare} 月币）。`
    : `📜 ${initiator.name} 提出和平离婚！${memberNames} 合并现金 ${pooled} 正常平均分（每人 ${baseShare} 月币）。`;

  pushLedgerRecord(state, turnEvents, {
    turnOwnerId: state.players[state.currentPlayerIndex]?.id ?? initiatorId,
    actorId: initiatorId,
    targetIds: members.map((m) => m.id).filter((id) => id !== initiatorId),
    category: 'divorce',
    summary,
    coinDeltas,
    starDeltas: {},
    dramaScore: 94,
    tags: [
      'divorce',
      'equal_split',
      forcedByThirdParty ? 'third_party_breakup' : 'voluntary_divorce',
    ],
  });

  return true;
}

export function applyBailoutIfNeeded(
  state: GameState,
  playerId: string,
  turnEvents: CausalRecord[],
  ctx: Pick<EffectContext, 'rng' | 'registry' | 'runtimeFlags'>,
): boolean {
  const player = getPlayer(state, playerId);
  if (player.coins > 0) return false;
  if (ctx.runtimeFlags.bailedOutThisTurn.has(playerId)) return false;

  ctx.runtimeFlags.bailedOutThisTurn.add(playerId);
  const prev = player.coins;
  player.coins = state.config.bailoutCoins;
  player.stats.bailoutsReceived += 1;

  const granted = giveRandomItemToPlayer(state, player, ctx.rng, ctx.registry);
  const itemText = granted
    ? `并获赠翻盘道具【${ctx.registry.getItem(granted)?.name ?? granted}】`
    : '';

  pushLedgerRecord(state, turnEvents, {
    turnOwnerId: state.players[state.currentPlayerIndex]?.id ?? player.id,
    actorId: player.id,
    targetIds: [],
    category: 'bailout',
    summary: `${player.name} 触发「星月低保」！现金回补至 ${player.coins} 月币${itemText}，绝不退场！`,
    coinDeltas: { [player.id]: player.coins - prev },
    starDeltas: {},
    dramaScore: 68,
    tags: ['bailout'],
  });

  return true;
}

export function executeEffects(
  state: GameState,
  effects: EffectOp[],
  ctx: EffectContext,
): void {
  const origActor = getPlayer(state, ctx.actorId);
  const origTarget = ctx.targetId
    ? state.players.find((p) => p.id === ctx.targetId) ?? null
    : null;

  for (const op of effects) {
    let effActor = origActor;
    let effTarget = origTarget;

    if (
      'counterable' in op &&
      op.counterable &&
      effTarget &&
      effTarget.id !== effActor.id
    ) {
      const intercept = tryInterceptCounter(state, effActor, effTarget, ctx);
      if (intercept === 'shield') continue;
      if (intercept === 'reflect') {
        const tmp = effActor;
        effActor = effTarget;
        effTarget = tmp;
      }
    }

    switch (op.type) {
      case 'delta_coins': {
        const recipients: PlayerState[] =
          op.target === 'actor'
            ? [effActor]
            : op.target === 'target'
              ? effTarget
                ? [effTarget]
                : []
              : op.target === 'all_others'
                ? state.players.filter((p) => p.id !== effActor.id)
                : [...state.players];

        const deltas: Record<string, number> = {};
        for (const p of recipients) {
          let amt = op.amount;
          if (amt > 0 && op.scaleWithMoonTide) {
            amt = Math.round(amt * getCoinMultiplier(state, p));
          } else if (amt > 0) {
            const personalMult = p.modifiers
              .filter((m) => m.kind === 'coin_multiplier')
              .reduce((acc, m) => acc * m.value, 1);
            amt = Math.round(amt * personalMult);
          }
          const prev = p.coins;
          p.coins = Math.max(0, p.coins + amt);
          deltas[p.id] = p.coins - prev;
          if (amt < 0 && effActor.id !== p.id) {
            adjustGrudge(state, p.id, effActor.id, Math.round(Math.abs(amt) / 5));
          }
        }
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: effActor.id,
          targetIds: recipients.map((r) => r.id),
          category: ctx.sourceCategory,
          summary: `${ctx.sourceName}：${Object.entries(deltas)
            .map(([id, d]) => `${getPlayer(state, id).name} ${d >= 0 ? `+${d}` : d}`)
            .join('，')}`,
          coinDeltas: deltas,
          starDeltas: {},
          dramaScore: ctx.dramaScore,
          tags: ctx.tags ?? [],
        });
        break;
      }

      case 'transfer_coins': {
        if (!effTarget) break;
        const payer = op.from === 'actor' ? effActor : effTarget;
        const receiver = op.to === 'actor' ? effActor : effTarget;
        let raw = op.amount ?? 0;
        if (op.percentOfSource !== undefined) {
          raw = Math.round(payer.coins * op.percentOfSource);
          if (op.minAmount !== undefined) raw = Math.max(op.minAmount, raw);
          if (op.maxAmount !== undefined) raw = Math.min(op.maxAmount, raw);
        }
        const actual = Math.min(payer.coins, Math.max(0, raw));
        payer.coins -= actual;
        receiver.coins += actual;
        adjustGrudge(state, payer.id, receiver.id, Math.max(12, Math.round(actual / 3)));

        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: receiver.id,
          targetIds: [payer.id],
          category: ctx.sourceCategory,
          summary: `${receiver.name} 发动【${ctx.sourceName}】，从 ${payer.name} 拿走 ${actual} 月币！`,
          coinDeltas: { [payer.id]: -actual, [receiver.id]: actual },
          starDeltas: {},
          dramaScore: ctx.dramaScore,
          tags: ctx.tags ?? [],
        });
        break;
      }

      case 'redistribute_coins': {
        if (op.target === 'actor_and_target') {
          let pairB = effTarget;
          if (!pairB && effActor.partnerIds.length > 0) {
            pairB = getPlayer(state, effActor.partnerIds[0]);
          }
          if (!pairB || pairB.id === effActor.id) break;
          const prevA = effActor.coins;
          const prevB = pairB.coins;
          const total = prevA + prevB;
          effActor.coins = Math.floor(total / 2);
          pairB.coins = total - effActor.coins;
          if (prevB > pairB.coins) {
            adjustGrudge(state, pairB.id, effActor.id, 30);
          }
          pushLedgerRecord(state, ctx.turnEvents, {
            turnOwnerId: ctx.turnOwnerId,
            actorId: effActor.id,
            targetIds: [pairB.id],
            category: ctx.sourceCategory,
            summary: `【${ctx.sourceName}】启动！${effActor.name} 与 ${pairB.name} 现金合并对半平分（各 ${effActor.coins}/${pairB.coins}）。`,
            coinDeltas: {
              [effActor.id]: effActor.coins - prevA,
              [pairB.id]: pairB.coins - prevB,
            },
            starDeltas: {},
            dramaScore: Math.max(ctx.dramaScore, 84),
            tags: ctx.tags ?? [],
          });
        } else {
          const total = state.players.reduce((acc, p) => acc + p.coins, 0);
          const avg = Math.floor(total / state.players.length);
          let rem = total - avg * state.players.length;
          const deltas: Record<string, number> = {};
          for (const p of state.players) {
            const prev = p.coins;
            const next = avg + (rem > 0 ? 1 : 0);
            if (rem > 0) rem -= 1;
            p.coins = next;
            deltas[p.id] = next - prev;
          }
          pushLedgerRecord(state, ctx.turnEvents, {
            turnOwnerId: ctx.turnOwnerId,
            actorId: effActor.id,
            targetIds: state.players.map((p) => p.id),
            category: ctx.sourceCategory,
            summary: `【${ctx.sourceName}】触发全桌均贫富！每人重分至约 ${avg} 月币！`,
            coinDeltas: deltas,
            starDeltas: {},
            dramaScore: 92,
            tags: ctx.tags ?? [],
          });
        }
        break;
      }

      case 'grant_star': {
        const targetP = op.target === 'actor' ? effActor : effTarget;
        if (!targetP) break;
        targetP.stars = Math.max(0, targetP.stars + op.amount);
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: targetP.id,
          targetIds: [],
          category: 'star',
          summary: `【${ctx.sourceName}】${targetP.name} 获得 ${op.amount} 颗星辉！`,
          coinDeltas: {},
          starDeltas: { [targetP.id]: op.amount },
          dramaScore: Math.max(ctx.dramaScore, 92),
          tags: ['bonus_star'],
        });
        break;
      }

      case 'draw_item': {
        const recipients =
          op.target === 'actor'
            ? [effActor]
            : op.target === 'target'
              ? effTarget
                ? [effTarget]
                : []
              : [...state.players];
        const gainedNames: string[] = [];
        for (const p of recipients) {
          for (let i = 0; i < op.count; i++) {
            const id = giveRandomItemToPlayer(
              state,
              p,
              ctx.rng,
              ctx.registry,
              op.category,
            );
            if (id) {
              gainedNames.push(`${p.name}→${ctx.registry.getItem(id)?.name ?? id}`);
            }
          }
        }
        if (gainedNames.length > 0) {
          pushLedgerRecord(state, ctx.turnEvents, {
            turnOwnerId: ctx.turnOwnerId,
            actorId: effActor.id,
            targetIds: recipients.map((r) => r.id),
            category: ctx.sourceCategory,
            summary: `【${ctx.sourceName}】道具补给：${gainedNames.join('、')}`,
            coinDeltas: {},
            starDeltas: {},
            dramaScore: ctx.dramaScore,
            tags: ctx.tags ?? [],
          });
        }
        break;
      }

      case 'steal_item': {
        if (!effTarget || effTarget.hand.length === 0) break;
        if (effActor.hand.length >= state.config.maxHandSize) break;
        const idx = nextInt(ctx.rng, 0, effTarget.hand.length - 1);
        const [stolenId] = effTarget.hand.splice(idx, 1);
        effActor.hand.push(stolenId);
        const cardName = ctx.registry.getItem(stolenId)?.name ?? stolenId;
        adjustGrudge(state, effTarget.id, effActor.id, 22);
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: effActor.id,
          targetIds: [effTarget.id],
          category: 'item',
          summary: `${effActor.name} 顺走了 ${effTarget.name} 的【${cardName}】！`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: ctx.dramaScore,
          tags: ['steal_item'],
        });
        break;
      }

      case 'move_steps': {
        const mover = op.target === 'actor' ? effActor : effTarget;
        if (!mover) break;
        let curr = mover.nodeId;
        for (let s = 0; s < Math.max(0, op.steps); s++) {
          const node = state.board.nodes[curr];
          if (!node || node.nextIds.length === 0) break;
          curr = node.nextIds[0];
        }
        mover.nodeId = curr;
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: mover.id,
          targetIds: [],
          category: ctx.sourceCategory,
          summary: `【${ctx.sourceName}】${mover.name} 顺势移动到了「${state.board.nodes[curr].name}」。`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: ctx.dramaScore,
          tags: ['extra_move'],
        });
        break;
      }

      case 'teleport_random': {
        const targetP = op.target === 'actor' ? effActor : effTarget;
        if (!targetP) break;
        const destId = computePositionFallbackRandomNode(
          state,
          targetP.nodeId,
          ctx.rng,
        );
        targetP.nodeId = destId;
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: targetP.id,
          targetIds: [],
          category: ctx.sourceCategory,
          summary: `【${ctx.sourceName}】${targetP.name} 被传送到了「${state.board.nodes[destId].name}」！`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: Math.max(ctx.dramaScore, 70),
          tags: ['teleport'],
        });
        break;
      }

      case 'swap_positions': {
        if (!effTarget || effTarget.id === effActor.id) break;
        const tmp = effActor.nodeId;
        effActor.nodeId = effTarget.nodeId;
        effTarget.nodeId = tmp;
        adjustGrudge(state, effTarget.id, effActor.id, 18);
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: effActor.id,
          targetIds: [effTarget.id],
          category: ctx.sourceCategory,
          summary: `${effActor.name} 与 ${effTarget.name} 移形换位！`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: Math.max(ctx.dramaScore, 80),
          tags: ['swap'],
        });
        break;
      }

      case 'override_dice': {
        const maxDice = getMaxDiceForMode(state.config.diceMode);
        const chosen =
          typeof ctx.diceOverrideChoice === 'number' &&
          Number.isFinite(ctx.diceOverrideChoice)
            ? Math.max(1, Math.min(maxDice, Math.round(ctx.diceOverrideChoice)))
            : Math.max(1, Math.min(maxDice, op.value));
        ctx.runtimeFlags.overrideDiceValue = chosen;
        break;
      }

      case 'dice_bonus': {
        ctx.runtimeFlags.extraDiceCount += op.diceCountDelta;
        break;
      }

      case 'place_trap': {
        const currNode = state.board.nodes[effActor.nodeId];
        const targetNodeId = currNode?.nextIds[0] ?? effActor.nodeId;
        state.traps.push({
          id: `trap_${state.round}_${++state.seq}`,
          nodeId: targetNodeId,
          ownerId: effActor.id,
          trapType: op.trapType,
          amount: op.amount ?? 60,
        });
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: effActor.id,
          targetIds: [],
          category: 'trap',
          summary:
            op.trapType === 'roadblock'
              ? `${effActor.name} 在前方「${state.board.nodes[targetNodeId].name}」摆下了月影路障！`
              : `${effActor.name} 悄悄在前方埋下了一颗星尘暗雷……`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: ctx.dramaScore,
          tags: ['place_trap', op.trapType],
        });
        break;
      }

      case 'apply_modifier': {
        const modTarget = op.target === 'actor' ? effActor : effTarget;
        if (!modTarget) break;
        modTarget.modifiers.push({
          id: `mod_${state.round}_${++state.seq}`,
          kind: op.modifierKind,
          value: op.value,
          expiresAfterRound: state.round + op.durationRounds - 1,
          label: op.label,
          sourcePlayerId: effActor.id,
        });
        if (op.modifierKind === 'gag_curse' && effActor.id !== modTarget.id) {
          adjustGrudge(state, modTarget.id, effActor.id, 12);
        }
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: effActor.id,
          targetIds: [modTarget.id],
          category: ctx.sourceCategory,
          summary: `${modTarget.name} 获得了状态【${op.label}】（持续 ${op.durationRounds} 轮）。`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: ctx.dramaScore,
          tags: ['modifier', op.modifierKind],
        });
        break;
      }

      case 'propose_marriage': {
        executeNearestMarriage(
          state,
          effActor.id,
          ctx.sourceName,
          ctx.turnEvents,
          effTarget ? [effTarget.id] : undefined,
          { respectCooldown: false },
        );
        break;
      }

      case 'marry_nearest': {
        executeNearestMarriage(
          state,
          effActor.id,
          ctx.sourceName,
          ctx.turnEvents,
          undefined,
          { respectCooldown: false, bonusEach: op.bonusEach },
        );
        break;
      }

      case 'divorce_split':
      case 'divorce_equal': {
        executeDivorce(
          state,
          effActor.id,
          op.forcedByThirdParty,
          ctx.sourceName,
          ctx.turnEvents,
          effTarget?.id ?? null,
        );
        break;
      }

      case 'grant_wedding_bonus': {
        const deltas: Record<string, number> = {};
        const targets: string[] = [];
        for (const group of state.marriages) {
          for (const id of group.memberIds) {
            const p = getPlayer(state, id);
            p.coins += op.amountEach;
            deltas[id] = (deltas[id] ?? 0) + op.amountEach;
            targets.push(id);
          }
        }
        if (targets.length > 0) {
          pushLedgerRecord(state, ctx.turnEvents, {
            turnOwnerId: ctx.turnOwnerId,
            actorId: effActor.id,
            targetIds: targets,
            category: 'marriage',
            summary: `【${ctx.sourceName}】恩爱暴击！所有已婚伴侣每人获赠 ${op.amountEach} 月币！`,
            coinDeltas: deltas,
            starDeltas: {},
            dramaScore: ctx.dramaScore,
            tags: ['wedding_bonus'],
          });
        }
        break;
      }

      case 'apply_jinx_spirit': {
        if (!effActor.modifiers.some((m) => m.kind === 'jinx_spirit')) {
          effActor.modifiers.push({
            id: `mod_${state.round}_${++state.seq}`,
            kind: 'jinx_spirit',
            value: op.penaltyPerTurn,
            expiresAfterRound: state.round + op.durationRounds - 1,
            label: '👻 小衰神附体',
          });
        }
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: effActor.id,
          targetIds: [],
          category: 'event',
          summary: `👻 【${ctx.sourceName}】小衰神抱住了 ${effActor.name}！（路上碰到别人可传染甩锅！）`,
          coinDeltas: {},
          starDeltas: {},
          dramaScore: Math.max(ctx.dramaScore, 80),
          tags: ['jinx_attached'],
        });
        break;
      }

      case 'lottery_enter': {
        const paid = Math.min(effActor.coins, op.ticketCost);
        effActor.coins -= paid;
        state.lotteryPot += paid;
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: effActor.id,
          targetIds: [],
          category: 'event',
          summary: `🎟️ ${effActor.name} 买了一张星月刮刮乐（-${paid} 币），奖池滚存至 ${state.lotteryPot} 月币！`,
          coinDeltas: { [effActor.id]: -paid },
          starDeltas: {},
          dramaScore: ctx.dramaScore,
          tags: ['lottery_enter'],
        });
        break;
      }

      case 'lottery_draw': {
        const prize = state.lotteryPot + op.baseJackpot;
        state.lotteryPot = 0;
        effActor.coins += prize;
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: effActor.id,
          targetIds: [],
          category: 'event',
          summary: `🎉 【${ctx.sourceName}】头奖开出！${effActor.name} 一口吞下奖池共 +${prize} 月币！！`,
          coinDeltas: { [effActor.id]: prize },
          starDeltas: {},
          dramaScore: 95,
          tags: ['lottery_jackpot'],
        });
        break;
      }

      case 'gossip_payout': {
        if (effActor.partnerIds.length > 0) {
          effActor.coins += op.amount;
          pushLedgerRecord(state, ctx.turnEvents, {
            turnOwnerId: ctx.turnOwnerId,
            actorId: effActor.id,
            targetIds: effActor.partnerIds,
            category: 'marriage',
            summary: `📰 【${ctx.sourceName}】CP 粉狂欢！${effActor.name} 狂收打赏 +${op.amount} 月币！`,
            coinDeltas: { [effActor.id]: op.amount },
            starDeltas: {},
            dramaScore: Math.max(ctx.dramaScore, 82),
            tags: ['chain_gossip_cp'],
          });
        } else if (op.marryIfNegative) {
          executeNearestMarriage(
            state,
            effActor.id,
            ctx.sourceName,
            ctx.turnEvents,
            undefined,
            { respectCooldown: false },
          );
        } else {
          const loss = Math.min(effActor.coins, 25);
          effActor.coins -= loss;
          pushLedgerRecord(state, ctx.turnEvents, {
            turnOwnerId: ctx.turnOwnerId,
            actorId: effActor.id,
            targetIds: [],
            category: 'event',
            summary: `📰 【${ctx.sourceName}】单身狗被狗仔拍到买单吃瓜（-${loss} 币）。`,
            coinDeltas: { [effActor.id]: -loss },
            starDeltas: {},
            dramaScore: 62,
            tags: ['chain_gossip_single'],
          });
        }
        break;
      }

      case 'remarry_alimony_audit': {
        const culprit = state.lastRemarrierId
          ? state.players.find((p) => p.id === state.lastRemarrierId)
          : null;
        if (!culprit) break;
        const paid = Math.min(culprit.coins, op.amount);
        culprit.coins -= paid;
        const others = state.players.filter((p) => p.id !== culprit.id);
        const each = others.length > 0 ? Math.floor(paid / others.length) : 0;
        const deltas: Record<string, number> = { [culprit.id]: -paid };
        for (const o of others) {
          o.coins += each;
          deltas[o.id] = each;
        }
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: culprit.id,
          targetIds: others.map((o) => o.id),
          category: 'divorce',
          summary: `⚖️ 【${ctx.sourceName}】热搜清算！重婚主角 ${culprit.name} 被判补偿全桌 ${paid} 月币吃瓜费！`,
          coinDeltas: deltas,
          starDeltas: {},
          dramaScore: 92,
          tags: ['chain_remarry_audit'],
        });
        break;
      }

      case 'trio_harmony_bonus': {
        const trio = state.marriages.find((m) => m.memberIds.length >= 3);
        if (!trio) break;
        const deltas: Record<string, number> = {};
        for (const id of trio.memberIds) {
          const p = getPlayer(state, id);
          p.coins += op.amountEach;
          deltas[id] = op.amountEach;
        }
        pushLedgerRecord(state, ctx.turnEvents, {
          turnOwnerId: ctx.turnOwnerId,
          actorId: trio.memberIds[0],
          targetIds: trio.memberIds.slice(1),
          category: 'marriage',
          summary: `✨ 【${ctx.sourceName}】三人行和谐典范！三人婚约全员获赠 +${op.amountEach} 月币！`,
          coinDeltas: deltas,
          starDeltas: {},
          dramaScore: 90,
          tags: ['chain_trio_bonus'],
        });
        break;
      }
    }
  }
}
