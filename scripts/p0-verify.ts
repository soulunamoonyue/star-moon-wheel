import { performance } from 'node:perf_hooks';
import type { RulesetConfig } from '../shared/types';
import { decideBotTurn } from '../server/engine/bot-heuristic';
import { getDefaultRegistry } from '../server/engine/content-registry';
import { createGame, stepTurn } from '../server/engine/game-engine';

const SIM_PLAYERS = [
  { id: 'p1', name: '人类玩家', isHuman: true, color: '#f59e0b' },
  { id: 'p2', name: 'DeepSeek', isHuman: false, companionId: 'deepseek', color: '#3b82f6' },
  { id: 'p3', name: 'Gemini', isHuman: false, companionId: 'gemini', color: '#10b981' },
  { id: 'p4', name: 'GLM', isHuman: false, companionId: 'glm', color: '#ec4899' },
];

interface SuiteStats {
  name: string;
  games: number;
  avgRounds: number;
  minRounds: number;
  p50Rounds: number;
  p90Rounds: number;
  earlyWinRate: number;
  estMinutesLow: number;
  estMinutesHigh: number;
  seatWinRates: number[];
  avgMarriages: number;
  avgDivorces: number;
  avgFlagBackfires: number;
  avgHighDramaEvents: number;
  avgBailouts: number;
  elapsedMs: number;
}

function estimateMinutesRange(avgRounds: number, playerCount: number): [number, number] {
  // Base seconds per round: ~25s human + (N-1)*14s AI
  const secsPerRound = 25 + (playerCount - 1) * 14;
  const baseMinutes = (avgRounds * secsPerRound) / 60;
  return [
    Number((baseMinutes * 1.15).toFixed(1)),
    Number((baseMinutes * 1.35).toFixed(1)),
  ];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.floor((sorted.length - 1) * p),
  );
  return sorted[idx];
}

function runSuite(
  name: string,
  gamesCount: number,
  presetId: string,
  configOverrides: Partial<RulesetConfig> = {},
): SuiteStats {
  const registry = getDefaultRegistry();
  const t0 = performance.now();

  const roundsList: number[] = [];
  const seatWins = [0, 0, 0, 0];
  let earlyWins = 0;
  let totalMarriages = 0;
  let totalDivorces = 0;
  let totalFlagBackfires = 0;
  let totalHighDrama = 0;
  let totalBailouts = 0;

  for (let i = 0; i < gamesCount; i++) {
    let state = createGame(
      {
        gameId: `${presetId}_${i}`,
        seed: 1000 + i * 37,
        presetId,
        configOverrides,
        players: SIM_PLAYERS,
      },
      registry,
    );

    let safetyTurns = 0;
    while (state.status === 'playing') {
      safetyTurns += 1;
      if (safetyTurns > 500) {
        throw new Error(`Infinite game loop detected in ${name} game ${i}`);
      }
      const actor = state.players[state.currentPlayerIndex];
      const decision = decideBotTurn(state, actor.id, registry);
      const step = stepTurn(state, decision, registry);
      state = step.state;
    }

    roundsList.push(state.round);
    if (
      state.winnerId &&
      state.winReason &&
      !state.winReason.startsWith('打满')
    ) {
      earlyWins += 1;
    }

    const winIdx = state.players.findIndex((p) => p.id === state.winnerId);
    if (winIdx >= 0) seatWins[winIdx] += 1;

    totalMarriages += state.players.reduce((a, p) => a + p.stats.marriagesCount, 0) / 2;
    totalDivorces += state.players.reduce((a, p) => a + p.stats.divorcesCount, 0) / 2;
    totalFlagBackfires += state.players.reduce((a, p) => a + p.stats.flagsBackfired, 0);
    totalBailouts += state.players.reduce((a, p) => a + p.stats.bailoutsReceived, 0);
    totalHighDrama += state.ledger.filter((r) => r.dramaScore >= 75).length;
  }

  const elapsedMs = performance.now() - t0;
  roundsList.sort((a, b) => a - b);
  const avgRounds = roundsList.reduce((a, b) => a + b, 0) / gamesCount;
  const [estLow, estHigh] = estimateMinutesRange(avgRounds, SIM_PLAYERS.length);

  return {
    name,
    games: gamesCount,
    avgRounds: Number(avgRounds.toFixed(2)),
    minRounds: roundsList[0],
    p50Rounds: percentile(roundsList, 0.5),
    p90Rounds: percentile(roundsList, 0.9),
    earlyWinRate: Number(((earlyWins / gamesCount) * 100).toFixed(1)),
    estMinutesLow: estLow,
    estMinutesHigh: estHigh,
    seatWinRates: seatWins.map((w) => Number(((w / gamesCount) * 100).toFixed(1))),
    avgMarriages: Number((totalMarriages / gamesCount).toFixed(2)),
    avgDivorces: Number((totalDivorces / gamesCount).toFixed(2)),
    avgFlagBackfires: Number((totalFlagBackfires / gamesCount).toFixed(2)),
    avgHighDramaEvents: Number((totalHighDrama / gamesCount).toFixed(2)),
    avgBailouts: Number((totalBailouts / gamesCount).toFixed(2)),
    elapsedMs: Number(elapsedMs.toFixed(1)),
  };
}

function printSuite(s: SuiteStats): void {
  console.log(`\n=== ${s.name} (${s.games} 局, 耗时 ${s.elapsedMs} ms) ===`);
  console.log(
    `轮次: avg=${s.avgRounds} | min=${s.minRounds} | P50=${s.p50Rounds} | P90=${s.p90Rounds} | 提前夺冠率=${s.earlyWinRate}%`,
  );
  console.log(
    `预估桌游时长(含插嘴缓冲): ${s.estMinutesLow} ~ ${s.estMinutesHigh} 分钟`,
  );
  console.log(`座位胜率分布 (P1..P4): ${s.seatWinRates.map((r) => `${r}%`).join(' / ')}`);
  console.log(
    `节目效果均局统计: 结婚=${s.avgMarriages}次 | 离婚=${s.avgDivorces}次 | Flag翻车=${s.avgFlagBackfires}次 | 高戏剧事件=${s.avgHighDramaEvents}条 | 低保=${s.avgBailouts}次`,
  );
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`P0 验收断言失败: ${msg}`);
}

function main(): void {
  console.log('🌙 《星月转盘》P0 引擎与 15-20 分钟节奏仿真验证');

  const suiteA = runSuite(
    'Suite A: 模式 A 摘星竞速 (标准 24 格)',
    100,
    'standard_15_20m',
    { mode: 'star_rush' },
  );
  printSuite(suiteA);

  const suiteB = runSuite(
    'Suite B: 模式 B 星城大亨 (标准 24 格)',
    100,
    'standard_15_20m',
    { mode: 'star_tycoon', maxRounds: 13 },
  );
  printSuite(suiteB);

  const suiteQuick = runSuite(
    'Suite C1: 极速 16 格 (quick_10m)',
    100,
    'quick_10m',
  );
  printSuite(suiteQuick);

  const suiteExt = runSuite(
    'Suite C2: 欢聚 36 格 (extended_25_30m)',
    100,
    'extended_25_30m',
  );
  printSuite(suiteExt);

  const suiteBranch = runSuite(
    'Suite C3: 双子星轨岔路图 (twin_star_orbit 24 格)',
    100,
    'standard_15_20m',
    { mapTemplateId: 'twin_star_orbit', nodeCount: 24 },
  );
  printSuite(suiteBranch);

  // Suite D: Hot-register JSON item & event proof
  const reg = getDefaultRegistry();
  reg.registerItem({
    id: 'p0_probe_item',
    name: '星轨加速徽章',
    description: 'P0 动态注册测试道具',
    category: 'economy',
    timing: 'before_roll',
    shopCost: 50,
    targetSelector: 'self',
    effects: [{ type: 'delta_coins', target: 'actor', amount: 100 }],
    dramaScore: 60,
    banterHints: ['测试成功'],
  });
  reg.registerEvent({
    id: 'p0_probe_event',
    title: '星月验证纪念奖',
    description: 'P0 动态注册测试事件',
    scope: 'global',
    weight: 1,
    effects: [{ type: 'delta_coins', target: 'all', amount: 25 }],
    dramaScore: 55,
    banterHints: ['纪念奖'],
  });
  assert(reg.getItem('p0_probe_item') !== undefined, '热注册道具应存在');
  assert(reg.getEvent('p0_probe_event') !== undefined, '热注册事件应存在');

  // Assertions for pacing & balance
  assert(
    suiteA.avgRounds >= 9.0 && suiteA.avgRounds <= 12.2,
    `Suite A 平均轮次应在 9.0..12.2 之间，当前=${suiteA.avgRounds}`,
  );
  assert(
    suiteA.earlyWinRate >= 20 && suiteA.earlyWinRate <= 85,
    `Suite A 提前夺冠率应在 20%..85% 之间，当前=${suiteA.earlyWinRate}%`,
  );
  assert(
    suiteA.estMinutesHigh >= 13 && suiteA.estMinutesLow <= 20,
    `Suite A 预估时长应覆盖 15-20 分钟，当前=${suiteA.estMinutesLow}~${suiteA.estMinutesHigh}`,
  );
  assert(
    suiteB.avgRounds >= 9.5 && suiteB.avgRounds <= 13.5,
    `Suite B 平均轮次应在 9.5..13.5 之间，当前=${suiteB.avgRounds}`,
  );
  assert(
    suiteB.earlyWinRate >= 15 && suiteB.earlyWinRate <= 85,
    `Suite B 提前夺冠率应在 15%..85% 之间，当前=${suiteB.earlyWinRate}%`,
  );
  assert(
    suiteQuick.avgRounds >= 5.5 && suiteQuick.avgRounds <= 8.5,
    `Suite Quick 平均轮次应在 5.5..8.5 之间，当前=${suiteQuick.avgRounds}`,
  );
  assert(
    suiteExt.avgRounds >= 13.0 && suiteExt.avgRounds <= 18.5,
    `Suite Extended 平均轮次应在 13.0..18.5 之间，当前=${suiteExt.avgRounds}`,
  );
  assert(
    suiteA.avgMarriages > 0.2 && suiteA.avgFlagBackfires > 0.2,
    '婚约与 Flag 翻车机制应自然触发',
  );
  assert(
    suiteA.seatWinRates[0] < 38 && suiteB.seatWinRates[0] < 38,
    '先手座位胜率不应严重失衡',
  );

  console.log('\n✅ 全部 P0 自动化仿真与可扩展性断言通过！');
}

main();
