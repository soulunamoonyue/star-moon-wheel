import { describe, expect, it } from 'vitest';
import {
  composeBoard,
  validateBoardConnectivity,
} from './board-composer';
import { ContentRegistry } from './content-registry';
import {
  executeDivorce,
  executeMarriage,
  executeNearestMarriage,
} from './effect-pipeline';
import {
  calcNetWorth,
  createGame,
  executePreRollAction,
  getPlayerView,
  stepTurn,
} from './game-engine';
import { createRngCursor } from './rng';

const TEST_PLAYERS = [
  { id: 'p1', name: '你', isHuman: true, color: '#f59e0b' },
  { id: 'p2', name: 'DeepSeek', isHuman: false, companionId: 'deepseek', color: '#3b82f6' },
  { id: 'p3', name: 'Gemini', isHuman: false, companionId: 'gemini', color: '#10b981' },
  { id: 'p4', name: 'GLM', isHuman: false, companionId: 'glm', color: '#ec4899' },
];

describe('BoardComposer dynamic node scaling & branching', () => {
  it('scales star_moon_ring cleanly across 16..40 nodes', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    const template = registry.getMapTemplate('star_moon_ring');

    for (const count of [16, 20, 24, 28, 32, 36, 40]) {
      const board = composeBoard(template, count, createRngCursor(100 + count));
      expect(board.nodeOrder).toHaveLength(count);
      expect(Object.keys(board.nodes)).toHaveLength(count);
      expect(() => validateBoardConnectivity(board)).not.toThrow();

      // Check portals are paired symmetrically
      const portals = board.nodeOrder
        .map((id) => board.nodes[id])
        .filter((n) => n.tileType === 'portal');
      expect(portals.length).toBe(2);
      expect(portals[0].portalTargetId).toBe(portals[1].id);
      expect(portals[1].portalTargetId).toBe(portals[0].id);
    }
  });

  it('builds twin_star_orbit with true multi-branch junctions and non-overlapping center', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    const template = registry.getMapTemplate('twin_star_orbit');

    for (const count of [20, 24, 32]) {
      const board = composeBoard(template, count, createRngCursor(count));
      expect(board.nodeOrder).toHaveLength(count);
      expect(() => validateBoardConnectivity(board)).not.toThrow();
      const junctions = board.nodeOrder
        .map((id) => board.nodes[id])
        .filter((n) => n.nextIds.length > 1);
      expect(junctions.length).toBeGreaterThanOrEqual(2);

      // Verify center (500, 500) is open and no two nodes collide
      const nodes = board.nodeOrder.map((id) => board.nodes[id]);
      for (const n of nodes) {
        const distFromCenter = Math.hypot(n.position.x - 500, n.position.y - 500);
        expect(distFromCenter).toBeGreaterThanOrEqual(220);
      }
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const d = Math.hypot(
            nodes[i].position.x - nodes[j].position.x,
            nodes[i].position.y - nodes[j].position.y,
          );
          expect(d).toBeGreaterThanOrEqual(55);
        }
      }
    }
  });
});

describe('JSON Content Registry hot-extensibility', () => {
  it('allows registering new items and events purely as JSON objects', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();

    registry.registerItem({
      id: 'golden_meteor',
      name: '黄金流星雨',
      description: '测试热扩展道具：立即获得 1 颗星辉和 50 月币。',
      category: 'economy',
      timing: 'before_roll',
      shopCost: 100,
      targetSelector: 'self',
      effects: [
        { type: 'grant_star', target: 'actor', amount: 1 },
        { type: 'delta_coins', target: 'actor', amount: 50 },
      ],
      dramaScore: 95,
      banterHints: ['测试热扩展成功'],
    });

    registry.registerEvent({
      id: 'aurora_blessing',
      title: '极光大放送',
      description: '测试热扩展事件：全员获得 120 月币。',
      scope: 'global',
      weight: 999,
      effects: [{ type: 'delta_coins', target: 'all', amount: 120 }],
      dramaScore: 80,
      banterHints: ['极光撒钱啦'],
    });

    const state = createGame(
      { seed: 42, players: TEST_PLAYERS },
      registry,
    );
    state.players[0].hand = ['golden_meteor'];
    const prevCoins = state.players[0].coins;

    const res = stepTurn(
      state,
      { useItemId: 'golden_meteor', buyStarIfAffordable: false },
      registry,
    );
    expect(res.state.players[0].stars).toBe(1);
    expect(res.state.players[0].coins).toBeGreaterThanOrEqual(prevCoins + 50);
    expect(
      res.turnEvents.some((e) => e.tags.includes('golden_meteor')),
    ).toBe(true);
  });
});

describe('Marriage (结婚礼金), Rent Waiver, and Divorce (离婚分家)', () => {
  it('collects wedding gifts, waives partner rent, enforces gift cap, and splits cash on divorce', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    const state = createGame({ seed: 77, players: TEST_PLAYERS }, registry);

    const turnEvents = [] as typeof state.ledger;
    const married = executeMarriage(
      state,
      'p1',
      'p2',
      '月老星亭',
      turnEvents,
    );
    expect(married).toBe(true);
    expect(state.players[0].partnerId).toBe('p2');
    expect(state.players[1].partnerId).toBe('p1');
    // p3 & p4 each paid 35 -> 70 pool split 35/35
    expect(state.players[0].coins).toBe(300 + 35);
    expect(state.players[1].coins).toBe(300 + 35);
    expect(state.players[2].coins).toBe(300 - 35);
    expect(state.players[3].coins).toBe(300 - 35);

    // Partner rent waiver test: find a property node, assign to p2, place p1 right before it with remote_dice_6? Easier: test via stepTurn with override_dice or direct 1-step node
    const propId = state.board.nodeOrder.find(
      (id) => state.board.nodes[id].tileType === 'property',
    )!;
    state.board.nodes[propId].ownerId = 'p2';
    state.board.nodes[propId].level = 2;
    // Place p1 1 step before propId and give remote_dice=1 via custom item
    const propIdx = state.board.nodeOrder.indexOf(propId);
    const prevId =
      state.board.nodeOrder[
        (propIdx - 1 + state.board.nodeOrder.length) %
          state.board.nodeOrder.length
      ];
    state.players[0].nodeId = prevId;
    registry.registerItem({
      id: 'test_step_1',
      name: '一步卡',
      description: 'test',
      category: 'movement',
      timing: 'before_roll',
      shopCost: 1,
      targetSelector: 'self',
      effects: [{ type: 'override_dice', value: 1 }],
      dramaScore: 10,
      banterHints: [],
    });
    state.players[0].hand = ['test_step_1'];
    const p1CoinsBefore = state.players[0].coins;
    const resRent = stepTurn(
      state,
      { useItemId: 'test_step_1' },
      registry,
    );
    expect(resRent.state.players[0].nodeId).toBe(propId);
    expect(resRent.state.players[0].coins).toBe(p1CoinsBefore);
    expect(
      resRent.turnEvents.some((e) => e.tags.includes('partner_rent_free')),
    ).toBe(true);

    // Normal voluntary divorce split: strictly equal 50/50 split with NO initiator penalty
    const s2 = resRent.state;
    s2.players[0].coins = 100;
    s2.players[1].coins = 400;
    const divEvents = [] as typeof s2.ledger;
    const divorced = executeDivorce(s2, 'p1', false, '自愿离婚', divEvents);
    expect(divorced).toBe(true);
    expect(s2.players[0].partnerId).toBeNull();
    expect(s2.players[0].partnerIds).toEqual([]);
    expect(s2.players[1].partnerId).toBeNull();
    // Pooled = 500 -> 250 / 250 equally
    expect(s2.players[0].coins).toBe(250);
    expect(s2.players[1].coins).toBe(250);
    // Flipped from -20 marriage fondness to positive grudge (+8)
    expect(s2.players[1].grudges['p1']).toBeGreaterThan(0);
    expect(divEvents[0].dramaScore).toBe(94);

    // Cooldown prevents immediate remarriage via executeMarriage
    const remarryTooSoon = executeMarriage(s2, 'p1', 'p2', '月老星亭', []);
    expect(remarryTooSoon).toBe(false);
  });

  it('supports 3-person marriage on tied nearest, remarry fault split (less for remarrier), and equal 3-way divorce', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    const state = createGame({ seed: 101, players: TEST_PLAYERS }, registry);

    // Place p2 and p3 tied at distance 1 from p1, and p4 far away
    const n1 = state.board.nodes[state.board.startNodeId].nextIds[0];
    const nFar = state.board.nodeOrder[Math.floor(state.board.nodeOrder.length / 2)];
    state.players[1].nodeId = n1; // p2 at dist 1
    state.players[2].nodeId = n1; // p3 at dist 1 (tie!)
    state.players[3].nodeId = nFar;

    const events = [] as typeof state.ledger;
    const ok = executeNearestMarriage(state, 'p1', '月老红线暴走', events);
    expect(ok).toBe(true);
    // 3-person marriage: p1, p2, p3 all married to each other
    expect(state.players[0].partnerIds.sort()).toEqual(['p2', 'p3']);
    expect(state.players[1].partnerIds.sort()).toEqual(['p1', 'p3']);
    expect(state.players[2].partnerIds.sort()).toEqual(['p1', 'p2']);
    expect(events.some((e) => e.tags.includes('trio_marriage'))).toBe(true);

    // Normal equal divorce splits 3-way cash evenly
    state.players[0].coins = 300;
    state.players[1].coins = 100;
    state.players[2].coins = 200;
    const divEv = [] as typeof state.ledger;
    executeDivorce(state, 'p1', false, '和平离婚', divEv);
    expect(state.players[0].coins).toBe(200);
    expect(state.players[1].coins).toBe(200);
    expect(state.players[2].coins).toBe(200);
    expect(state.players[0].partnerIds).toEqual([]);

    // Now test Remarry Fault Split: p1 marries p2, then p1 triggers nearest marriage with p4
    const s2 = createGame({ seed: 102, players: TEST_PLAYERS }, registry);
    executeMarriage(s2, 'p1', 'p2', '月老星亭', []);
    s2.players[0].coins = 200;
    s2.players[1].coins = 200; // pooled = 400
    s2.players[2].nodeId = nFar;
    s2.players[3].nodeId = n1; // p4 is nearest to p1 (at start), p2 is still at start -> wait move p2 away
    s2.players[1].nodeId = nFar;
    const remarryEv = [] as typeof s2.ledger;
    executeNearestMarriage(s2, 'p1', '月老红线暴走', remarryEv);
    // p1 betrayed p2 for p4! Pooled 400: p1 gets floor(200 * 0.7) = 140, loyal p2 gets 260 (+ wedding gift deduction -35 = 225)
    // Note: p2 is a guest to p1+p4's new wedding, so p2 got 260 from divorce split then paid 35 wedding gift -> 225!
    // p1 got 140 from divorce split + half of (p2+p3 gifts = 70 -> 35) = 175!
    expect(s2.players[1].coins).toBe(225);
    expect(s2.players[0].coins).toBe(175);
    expect(s2.players[0].partnerIds).toEqual(['p4']);
    // Spiked +50 from -20 marriage fondness -> 30
    expect(s2.players[1].grudges['p1']).toBeGreaterThanOrEqual(30);
    expect(remarryEv.some((e) => e.tags.includes('remarry_breakup'))).toBe(true);
    expect(s2.worldTags.some((w) => w.tag === 'had_remarry')).toBe(true);
  });

  it('executes standalone pre-roll item action (remote_dice_6) before rolling and supports custom diceValue', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    const state = createGame({ seed: 55, players: TEST_PLAYERS }, registry);
    state.players[0].hand = ['remote_dice_6'];

    const pre = executePreRollAction(state, 'p1', {
      kind: 'use_item',
      itemId: 'remote_dice_6',
      diceValue: 3,
    });
    expect(pre.state.players[0].hand).toEqual([]);
    expect(pre.state.players[0].pendingDiceOverride).toBe(3);
    expect(pre.state.currentPlayerIndex).toBe(0); // Still p1's turn!

    const rolled = stepTurn(pre.state, {}, registry);
    expect(rolled.rollTotal).toBe(3);
    expect(rolled.state.players[0].pendingDiceOverride).toBeNull();

    // Verify clamping against diceMode ceiling (1d6 clamps 11 -> 6)
    const state1d6 = createGame(
      {
        seed: 56,
        configOverrides: { diceMode: '1d6' },
        players: TEST_PLAYERS,
      },
      registry,
    );
    state1d6.players[0].hand = ['remote_dice_6'];
    const clampedPre = executePreRollAction(state1d6, 'p1', {
      kind: 'use_item',
      itemId: 'remote_dice_6',
      diceValue: 11,
    });
    expect(clampedPre.state.players[0].pendingDiceOverride).toBe(6);
  });

  it('supports third-party divorce_decree splitting a rival couple', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    const state = createGame({ seed: 88, players: TEST_PLAYERS }, registry);
    executeMarriage(state, 'p2', 'p3', '月老星亭', []);
    state.players[1].coins = 500;
    state.players[2].coins = 100;
    state.players[0].hand = ['divorce_decree'];

    const res = stepTurn(
      state,
      { useItemId: 'divorce_decree', itemTargetId: 'p2' },
      registry,
    );
    expect(res.state.players[1].partnerId).toBeNull();
    expect(res.state.players[2].partnerId).toBeNull();
    // Third-party forced divorce splits 50/50 without initiator penalty
    expect(res.state.players[1].coins).toBe(300);
    expect(res.state.players[2].coins).toBe(300);
    expect(res.state.players[1].grudges['p1']).toBeGreaterThan(0);
    expect(res.state.players[2].grudges['p1']).toBeGreaterThan(0);
  });
});

describe('Counter cards, Flag Karma, Bailout, and Secret View Isolation', () => {
  it('reflects pickpocket back via mirror_reflect and hides rival hands in getPlayerView', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    const state = createGame({ seed: 12, players: TEST_PLAYERS }, registry);
    state.players[0].hand = ['pickpocket'];
    state.players[1].hand = ['mirror_reflect'];
    state.players[0].coins = 200;
    state.players[1].coins = 300;

    // Secret view hides p2 hand from p1
    const viewP1 = getPlayerView(state, 'p1');
    expect(viewP1.players[0].hand).toEqual(['pickpocket']);
    expect(viewP1.players[1].hand).toBeNull();
    expect(viewP1.players[1].handCount).toBe(1);

    const res = stepTurn(
      state,
      { useItemId: 'pickpocket', itemTargetId: 'p2' },
      registry,
    );
    expect(
      res.turnEvents.some((e) => e.tags.includes('counter_reflect')),
    ).toBe(true);
    // p2 should no longer hold mirror_reflect and should have taken coins from p1
    expect(res.state.players[1].hand).toEqual([]);
    expect(res.state.players[1].coins).toBeGreaterThan(300);
  });

  it('triggers Flag Karma backfire when boasting high_roll and rolling 1', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    registry.registerItem({
      id: 'force_1',
      name: '乌龟骰子',
      description: 'test roll 1',
      category: 'movement',
      timing: 'before_roll',
      shopCost: 1,
      targetSelector: 'self',
      effects: [{ type: 'override_dice', value: 1 }],
      dramaScore: 10,
      banterHints: [],
    });

    const state = createGame({ seed: 5, players: TEST_PLAYERS }, registry);
    state.players[0].hand = ['force_1'];

    const res = stepTurn(
      state,
      {
        flagIntent: 'high_roll',
        openingLine: '这把必掷 6 点！',
        useItemId: 'force_1',
      },
      registry,
    );
    expect(res.rollTotal).toBe(1);
    expect(res.state.players[0].stats.flagsBackfired).toBe(1);
    expect(
      res.turnEvents.some((e) => e.tags.includes('flag_backfire')),
    ).toBe(true);
  });

  it('guarantees No Elimination via bailout and evaluates star_tycoon netWorth', () => {
    const registry = new ContentRegistry();
    registry.loadFromDir();
    const state = createGame(
      {
        seed: 99,
        players: TEST_PLAYERS,
        configOverrides: { mode: 'star_tycoon', targetNetWorth: 900 },
      },
      registry,
    );
    expect(calcNetWorth(state, state.players[0])).toBe(300);

    // Force p1 to 0 coins before stepping a non-bonus turn
    state.players[0].coins = 0;
    const res = stepTurn(state, { buyOrUpgradeProperty: false }, registry);
    expect(res.state.players[0].coins).toBeGreaterThan(0);
    expect(res.state.players[0].stats.bailoutsReceived).toBe(1);
  });
});
