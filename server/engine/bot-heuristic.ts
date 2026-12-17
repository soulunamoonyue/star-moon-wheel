import type { GameState, PlayerState, TurnDecision } from '../../shared/types';
import {
  computeNextBranchToward,
  shortestPathDistance,
} from './board-composer';
import { type ContentRegistry, getDefaultRegistry } from './content-registry';

function pickSingleCandidate(
  state: GameState,
  self: PlayerState,
): PlayerState | null {
  const candidates = state.players.filter(
    (p) =>
      p.id !== self.id &&
      p.partnerIds.length === 0 &&
      state.round >= p.marriageCooldownUntilRound &&
      (self.grudges[p.id] ?? 0) < 35,
  );
  if (candidates.length === 0) return null;
  candidates.sort(
    (a, b) => (self.grudges[a.id] ?? 0) - (self.grudges[b.id] ?? 0),
  );
  return candidates[0];
}

function pickLeadingRival(
  state: GameState,
  self: PlayerState,
): PlayerState {
  const others = state.players.filter((p) => p.id !== self.id);
  others.sort(
    (a, b) => b.stars - a.stars || b.coins - a.coins,
  );
  return others[0];
}

export function decideBotTurn(
  state: GameState,
  playerId: string,
  registry: ContentRegistry = getDefaultRegistry(),
): TurnDecision {
  const self = state.players.find((p) => p.id === playerId);
  if (!self) {
    throw new Error(`Bot player not found: ${playerId}`);
  }

  const decision: TurnDecision = {
    buyStarIfAffordable: true,
  };

  // 1. Check voluntary divorce if married and financially/dramatically motivated
  if (state.config.enableMarriage && self.partnerIds.length > 0) {
    const partners = state.players.filter((p) => self.partnerIds.includes(p.id));
    if (partners.length > 0) {
      const avgPartnerCoins =
        partners.reduce((s, p) => s + p.coins, 0) / partners.length;
      const cashGap = avgPartnerCoins - self.coins;
      const maxGrudge = Math.max(
        ...partners.map((p) => self.grudges[p.id] ?? 0),
      );
      if (cashGap >= 200 || maxGrudge >= 40) {
        decision.voluntaryDivorce = true;
      }
    }
  }

  // 2. Matchmaker proposal target: half the time let nearest-player auto-pick (enabling trio/remarry!)
  if (state.config.enableMarriage && self.partnerIds.length === 0 && (state.seq % 2 === 0)) {
    const single = pickSingleCandidate(state, self);
    if (single) {
      decision.matchmakerProposeTargetId = single.id;
    }
  }

  // 3. Evaluate pre-roll items
  const altarDist = state.starAltarNodeId
    ? shortestPathDistance(state.board, self.nodeId, state.starAltarNodeId)
    : Infinity;

  for (const itemId of self.hand) {
    const item = registry.getItem(itemId);
    if (!item || item.timing !== 'before_roll') continue;

    const maxDice =
      state.config.diceMode === '2d6'
        ? 12
        : state.config.diceMode === '1d8'
          ? 8
          : 6;
    if (
      itemId === 'remote_dice_6' &&
      altarDist >= 1 &&
      altarDist <= maxDice &&
      self.coins >= state.config.starCost
    ) {
      decision.useItemId = itemId;
      decision.itemDiceValue = altarDist;
      break;
    }
    if (itemId === 'marriage_contract' && self.partnerIds.length === 0 && state.config.enableMarriage) {
      const candidate = pickSingleCandidate(state, self);
      if (candidate) {
        decision.useItemId = itemId;
        decision.itemTargetId = candidate.id;
        break;
      }
    }
    if (itemId === 'divorce_decree' && state.config.enableMarriage) {
      const rivalMarried = state.players.find(
        (p) =>
          p.partnerIds.length > 0 &&
          p.id !== self.id &&
          !p.partnerIds.includes(self.id),
      );
      if (rivalMarried) {
        decision.useItemId = itemId;
        decision.itemTargetId = rivalMarried.id;
        break;
      }
    }
    if (itemId === 'equalize_wealth') {
      const richest = [...state.players]
        .filter((p) => p.id !== self.id)
        .sort((a, b) => b.coins - a.coins)[0];
      if (richest && richest.coins - self.coins >= 120) {
        decision.useItemId = itemId;
        decision.itemTargetId = richest.id;
        break;
      }
    }
    if (itemId === 'pickpocket') {
      const richest = [...state.players]
        .filter((p) => p.id !== self.id)
        .sort((a, b) => b.coins - a.coins)[0];
      if (richest && richest.coins >= 120) {
        decision.useItemId = itemId;
        decision.itemTargetId = richest.id;
        break;
      }
    }
    if (
      itemId === 'swap_pos' &&
      state.config.mode === 'star_rush' &&
      state.starAltarNodeId
    ) {
      const betterPlaced = state.players
        .filter((p) => p.id !== self.id)
        .find(
          (p) =>
            shortestPathDistance(state.board, p.nodeId, state.starAltarNodeId!) +
              2 <
            altarDist,
        );
      if (betterPlaced && self.coins >= state.config.starCost) {
        decision.useItemId = itemId;
        decision.itemTargetId = betterPlaced.id;
        break;
      }
    }
    if (
      itemId === 'double_dice' ||
      itemId === 'moon_blessing' ||
      itemId === 'roadblock' ||
      itemId === 'tax_mine' ||
      itemId === 'sweet_candy' ||
      itemId === 'item_snatch' ||
      itemId === 'gag_sticker'
    ) {
      const rival = pickLeadingRival(state, self);
      if (itemId === 'item_snatch' && rival.hand.length === 0) continue;
      decision.useItemId = itemId;
      decision.itemTargetId = rival.id;
      break;
    }
  }

  // 4. Branch choices for junctions
  const branchChoices: Record<string, string> = {};
  const branchGoal =
    state.config.mode === 'star_rush' && state.starAltarNodeId
      ? state.starAltarNodeId
      : state.board.startNodeId;
  for (const nodeId of state.board.nodeOrder) {
    const node = state.board.nodes[nodeId];
    if (node.nextIds.length > 1) {
      branchChoices[nodeId] = computeNextBranchToward(
        state.board,
        nodeId,
        branchGoal,
      );
    }
  }
  decision.branchChoices = branchChoices;

  // 5. Property buy/upgrade decision
  if (state.config.mode === 'star_tycoon') {
    decision.buyOrUpgradeProperty = self.coins >= 140;
  } else {
    // In star_rush, keep enough reserve if close to buying a star
    const reserve = altarDist <= 8 ? state.config.starCost * 0.65 : 70;
    decision.buyOrUpgradeProperty = self.coins >= 120 + reserve;
  }

  // 6. Shop decision
  if (self.hand.length < state.config.maxHandSize && self.coins >= 160) {
    const shopChoices = ['remote_dice_6', 'pickpocket', 'star_shield', 'moon_blessing'];
    const pickIdx = (state.round + state.seq) % shopChoices.length;
    decision.buyShopItemId = shopChoices[pickIdx];
  }

  // 7. Boast / Flag (~35% turns)
  const rollSeed = (state.seq + state.round * 7) % 10;
  if (rollSeed === 1 || rollSeed === 4) {
    decision.flagIntent = 'high_roll';
    decision.openingLine = '这把看我稳稳摇个大点数！';
  } else if (
    rollSeed === 7 &&
    state.config.mode === 'star_rush' &&
    altarDist <= 6 &&
    self.coins >= state.config.starCost
  ) {
    decision.flagIntent = 'get_star';
    decision.openingLine = '这回合必拿下那颗星！';
  } else if (rollSeed === 9) {
    decision.flagIntent = 'safe_turn';
    decision.openingLine = '今天运气稳得很，绝对不亏钱。';
  }

  return decision;
}
