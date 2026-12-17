import { randomUUID } from 'node:crypto';
import type {
  BanterMessage,
  CompanionRuntimeConfig,
  EventPopupPayload,
  GameState,
  PlayerPublicView,
  PreRollAction,
  RoomMeta,
  RoomSnapshotResponse,
  RulesetConfig,
  TurnDecision,
  WheelMemoryRecord,
  WsServerEvent,
} from '../../shared/types';
import {
  buildPopupFromEvents,
  buildQuickHumanPrompts,
  computeEndgameAwards,
  decideAiTurnWithLlm,
  generateEndgameDiaries,
  generateOpeningCallback,
  generateTurnReaction,
  orchestrateInterjections,
  replyToHumanBanter,
} from '../ai/banter-director';
import {
  ContentRegistry,
  getDefaultRegistry,
} from '../engine/content-registry';
import {
  createGame,
  executePreRollAction,
  getPlayerView,
  stepTurn,
} from '../engine/game-engine';
import {
  LocalWheelMemoryAdapter,
  type WheelMemoryAdapter,
} from '../memory/adapter';
import { type PersistedRoom, RoomStore } from './store';

export interface RoomManagerOptions {
  aiStepDelayMs?: number;
  aiPostAnimDelayMs?: number;
  registry?: ContentRegistry;
  memoryAdapter?: WheelMemoryAdapter;
}

interface ActiveRoomRuntime {
  meta: RoomMeta;
  state: GameState;
  companions: CompanionRuntimeConfig[];
  banter: BanterMessage[];
  diaries: WheelMemoryRecord[];
  pastMemorySummaries: Map<string, string>;
  cooldownMap: Map<string, number>;
  aiBusyPlayerId: string | null;
  aiLoopRunning: boolean;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class RoomManager {
  private store: RoomStore;
  private registry: ContentRegistry;
  private memoryAdapter: WheelMemoryAdapter;
  private rooms = new Map<string, ActiveRoomRuntime>();
  private listeners = new Map<string, Set<(ev: WsServerEvent) => void>>();
  private aiStepDelayMs: number;
  private aiPostAnimDelayMs: number;

  constructor(store: RoomStore, options: RoomManagerOptions = {}) {
    this.store = store;
    this.registry = options.registry ?? getDefaultRegistry();
    this.memoryAdapter = options.memoryAdapter ?? new LocalWheelMemoryAdapter();
    this.aiStepDelayMs = options.aiStepDelayMs ?? 1100;
    this.aiPostAnimDelayMs = options.aiPostAnimDelayMs ?? 1800;
  }

  subscribe(gameId: string, fn: (ev: WsServerEvent) => void): () => void {
    let set = this.listeners.get(gameId);
    if (!set) {
      set = new Set();
      this.listeners.set(gameId, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  private emit(gameId: string, ev: WsServerEvent): void {
    const set = this.listeners.get(gameId);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(ev);
      } catch {
        /* ignore subscriber error */
      }
    }
  }

  private getOrLoadRuntime(gameId: string): ActiveRoomRuntime | null {
    const existing = this.rooms.get(gameId);
    if (existing) return existing;
    const loaded = this.store.loadRoom(gameId);
    if (!loaded) return null;
    const runtime: ActiveRoomRuntime = {
      meta: loaded.meta,
      state: loaded.state,
      companions: loaded.companions,
      banter: loaded.banter,
      diaries: loaded.diaries ?? [],
      pastMemorySummaries: new Map(),
      cooldownMap: new Map(),
      aiBusyPlayerId: null,
      aiLoopRunning: false,
    };
    this.rooms.set(gameId, runtime);
    return runtime;
  }

  private persistRuntime(rt: ActiveRoomRuntime): void {
    const payload: PersistedRoom = {
      meta: rt.meta,
      state: rt.state,
      companions: rt.companions,
      banter: rt.banter,
      diaries: rt.diaries,
    };
    this.store.saveRoom(payload);
  }

  private pushBanter(rt: ActiveRoomRuntime, msg: BanterMessage): void {
    rt.banter.push(msg);
    if (rt.banter.length > 150) {
      rt.banter = rt.banter.slice(-150);
    }
    this.emit(rt.meta.gameId, { type: 'banter', data: msg });
  }

  buildSnapshot(gameId: string): RoomSnapshotResponse | null {
    const rt = this.getOrLoadRuntime(gameId);
    if (!rt) return null;
    const human = rt.state.players.find((p) => p.isHuman) ?? rt.state.players[0];
    const view: PlayerPublicView = getPlayerView(rt.state, human.id);
    const { quickBoasts, quickChats } = buildQuickHumanPrompts(rt.state, human);

    return {
      meta: rt.meta,
      view,
      companions: rt.companions,
      banter: [...rt.banter],
      quickBoasts,
      quickChats,
      aiBusyPlayerId: rt.aiBusyPlayerId,
      awards: computeEndgameAwards(rt.state),
      diaries: [...rt.diaries],
    };
  }

  private broadcastSnapshot(rt: ActiveRoomRuntime): void {
    const snap = this.buildSnapshot(rt.meta.gameId);
    if (snap) {
      this.emit(rt.meta.gameId, { type: 'snapshot', data: snap });
    }
  }

  createRoom(input: {
    title: string;
    humanName: string;
    presetId: string;
    seed?: number;
    configOverrides?: Partial<RulesetConfig>;
    companions: CompanionRuntimeConfig[];
  }): RoomSnapshotResponse {
    const registry = this.registry;
    const gameId = `smw_${randomUUID().slice(0, 8)}`;

    const playersInput = [
      {
        id: 'human',
        name: input.humanName,
        isHuman: true,
        color: '#f59e0b',
      },
      ...input.companions.map((c, idx) => ({
        id: `ai_${idx + 1}`,
        name: c.name,
        isHuman: false,
        companionId: c.id,
        color: c.color,
      })),
    ];

    const state = createGame(
      {
        gameId,
        seed: input.seed,
        presetId: input.presetId,
        configOverrides: input.configOverrides,
        players: playersInput,
      },
      registry,
    );

    const now = new Date().toISOString();
    const meta: RoomMeta = {
      gameId,
      title: input.title,
      mode: state.config.mode,
      mapName: state.board.name,
      nodeCount: state.board.nodeOrder.length,
      round: state.round,
      maxRounds: state.config.maxRounds,
      status: state.status,
      playerNames: state.players.map((p) => p.name),
      createdAt: now,
      updatedAt: now,
    };

    const welcomeBanter: BanterMessage = {
      id: `msg_${randomUUID().slice(0, 8)}`,
      round: 1,
      turnSeq: 0,
      playerId: 'system',
      playerName: '星月司仪',
      color: '#fbbf24',
      avatarEmoji: '🌙',
      isHuman: false,
      kind: 'system_highlight',
      mood: 'sweet',
      text: `欢迎来到「${state.board.name}」（${state.board.nodeOrder.length} 格 · ${state.config.mode === 'star_rush' ? `摘星目标 ${state.config.targetStars}⭐` : `大亨目标 ${state.config.targetNetWorth}💰`}）！请先挑一句开场大话或直接掷骰吧~`,
      createdAt: now,
    };

    const rt: ActiveRoomRuntime = {
      meta,
      state,
      companions: input.companions,
      banter: [welcomeBanter],
      diaries: [],
      pastMemorySummaries: new Map(),
      cooldownMap: new Map(),
      aiBusyPlayerId: null,
      aiLoopRunning: false,
    };

    this.rooms.set(gameId, rt);
    this.persistRuntime(rt);
    return this.buildSnapshot(gameId)!;
  }

  async hydrateOpeningCallbacks(gameId: string): Promise<void> {
    const rt = this.getOrLoadRuntime(gameId);
    if (!rt) return;
    const human = rt.state.players.find((p) => p.isHuman);
    const humanName = human?.name ?? '你';
    let emittedCount = 0;

    for (const companion of rt.companions) {
      const memories = await this.memoryAdapter.loadCompanionMemories(
        companion.id,
        1,
      );
      if (memories.length === 0) continue;
      const latest = memories[0];
      rt.pastMemorySummaries.set(
        companion.id,
        `上次(${latest.playedAt.slice(0, 10)})第${latest.placement}名，胜者${latest.winnerName}${latest.highlights[0] ? `，名场面「${latest.highlights[0]}」` : ''}`,
      );
      if (emittedCount >= 2) continue;

      const provider =
        this.store.getProvider(companion.providerId) ??
        this.store.getProvider('mock');
      if (!provider) continue;

      const msg = await generateOpeningCallback(
        companion,
        provider,
        latest,
        humanName,
      );
      if (msg) {
        this.pushBanter(rt, msg);
        emittedCount++;
      }
    }
    if (emittedCount > 0) {
      this.persistRuntime(rt);
    }
  }

  async ensureEndgameDiaries(
    gameId: string,
    forceRegenerate = false,
  ): Promise<WheelMemoryRecord[]> {
    const rt = this.getOrLoadRuntime(gameId);
    if (!rt) throw new Error(`Room not found: ${gameId}`);
    if (rt.state.status !== 'finished') {
      throw new Error('Game has not finished yet');
    }
    if (rt.diaries.length > 0 && !forceRegenerate) {
      return rt.diaries;
    }

    const awards = computeEndgameAwards(rt.state);
    const diaries = await generateEndgameDiaries(
      rt.state,
      rt.companions,
      awards,
      (pid) => this.store.getProvider(pid) ?? undefined,
    );
    for (const rec of diaries) {
      await this.memoryAdapter.saveEpisodeMemory(rec);
    }
    rt.diaries = diaries;
    this.persistRuntime(rt);
    this.broadcastSnapshot(rt);
    return diaries;
  }

  async submitHumanPreAction(
    gameId: string,
    action: PreRollAction,
  ): Promise<{ room: RoomSnapshotResponse; popup: EventPopupPayload | null }> {
    const rt = this.getOrLoadRuntime(gameId);
    if (!rt) throw new Error(`Room not found: ${gameId}`);
    const activePlayer = rt.state.players[rt.state.currentPlayerIndex];
    if (!activePlayer.isHuman) {
      throw new Error(`Not human turn; waiting for ${activePlayer.name}`);
    }

    const registry = this.registry;
    const res = executePreRollAction(rt.state, activePlayer.id, action, registry);
    rt.state = res.state;
    this.persistRuntime(rt);
    this.broadcastSnapshot(rt);

    const popup = buildPopupFromEvents(
      rt.state,
      res.turnEvents,
      { forceShow: true, itemId: res.itemId },
      registry,
    );
    if (popup) {
      this.emit(gameId, { type: 'popup', data: popup });
    }

    const banterMode = rt.state.config.banterMode ?? 'active';
    void orchestrateInterjections({
      state: rt.state,
      actorId: activePlayer.id,
      turnEvents: res.turnEvents,
      companions: rt.companions,
      getProvider: (pid) => this.store.getProvider(pid),
      cooldownMap: rt.cooldownMap,
      banterMode,
      onMessage: (msg) => {
        this.pushBanter(rt, msg);
        this.persistRuntime(rt);
      },
    });

    return { room: this.buildSnapshot(gameId)!, popup };
  }

  async submitHumanAction(
    gameId: string,
    decision: TurnDecision,
  ): Promise<RoomSnapshotResponse> {
    const rt = this.getOrLoadRuntime(gameId);
    if (!rt) {
      throw new Error(`Room not found: ${gameId}`);
    }
    if (rt.state.status !== 'playing') {
      throw new Error('Game has already finished');
    }
    const activePlayer = rt.state.players[rt.state.currentPlayerIndex];
    if (!activePlayer.isHuman) {
      throw new Error(`Not human turn; waiting for ${activePlayer.name}`);
    }

    if (decision.openingLine && decision.openingLine.trim()) {
      this.pushBanter(rt, {
        id: `msg_${randomUUID().slice(0, 8)}`,
        round: rt.state.round,
        turnSeq: rt.state.seq,
        playerId: activePlayer.id,
        playerName: activePlayer.name,
        color: activePlayer.color,
        avatarEmoji: '🌟',
        isHuman: true,
        kind: 'boast',
        mood: decision.flagIntent ? 'smug' : 'calm',
        text: decision.openingLine.trim(),
        createdAt: new Date().toISOString(),
      });
    }

    const registry = this.registry;
    const step = stepTurn(rt.state, decision, registry);
    rt.state = step.state;
    this.persistRuntime(rt);

    this.emit(gameId, {
      type: 'turn_anim',
      data: {
        actorId: activePlayer.id,
        actorName: activePlayer.name,
        diceRolls: step.diceRolls,
        rollTotal: step.rollTotal,
        pathNodeIds: step.pathNodeIds,
        events: step.turnEvents,
      },
    });
    this.broadcastSnapshot(rt);

    const humanPopup = buildPopupFromEvents(rt.state, step.turnEvents, {}, registry);
    if (humanPopup) {
      this.emit(gameId, { type: 'popup', data: humanPopup });
    }

    const banterMode = rt.state.config.banterMode ?? 'active';
    void orchestrateInterjections({
      state: rt.state,
      actorId: activePlayer.id,
      turnEvents: step.turnEvents,
      companions: rt.companions,
      getProvider: (pid) => this.store.getProvider(pid),
      cooldownMap: rt.cooldownMap,
      banterMode,
      onMessage: (msg) => {
        this.pushBanter(rt, msg);
        this.persistRuntime(rt);
      },
    });

    if (rt.state.status === 'playing') {
      await this.runAiTurnsLoop(gameId);
    } else if (rt.state.status === 'finished') {
      await this.ensureEndgameDiaries(gameId);
    }

    return this.buildSnapshot(gameId)!;
  }

  async runAiTurnsLoop(gameId: string): Promise<void> {
    const rt = this.getOrLoadRuntime(gameId);
    if (!rt || rt.aiLoopRunning) return;
    rt.aiLoopRunning = true;
    const registry = this.registry;

    try {
      while (rt.state.status === 'playing') {
        const current = rt.state.players[rt.state.currentPlayerIndex];
        if (current.isHuman) break;

        rt.aiBusyPlayerId = current.id;
        this.emit(gameId, {
          type: 'ai_status',
          data: { playerId: current.id, status: `${current.name} 思考策略中…` },
        });

        const companion =
          rt.companions.find(
            (c) => c.id === current.companionId || c.name === current.name,
          ) ?? rt.companions[0];
        const provider =
          this.store.getProvider(companion.providerId) ??
          this.store.getProvider('mock')!;

        const { decision, openingLine, mood, expression, action } =
          await decideAiTurnWithLlm(
            rt.state,
            current,
            companion,
            provider,
            rt.banter,
            registry,
            rt.pastMemorySummaries.get(companion.id),
          );

        this.pushBanter(rt, {
          id: `msg_${randomUUID().slice(0, 8)}`,
          round: rt.state.round,
          turnSeq: rt.state.seq,
          playerId: current.id,
          playerName: current.name,
          color: current.color,
          avatarEmoji: companion.avatarEmoji,
          isHuman: false,
          kind: 'boast',
          mood,
          expression,
          action,
          text: openingLine,
          createdAt: new Date().toISOString(),
        });

        await sleep(this.aiStepDelayMs);

        const step = stepTurn(rt.state, decision, registry);
        rt.state = step.state;
        this.persistRuntime(rt);

        this.emit(gameId, {
          type: 'turn_anim',
          data: {
            actorId: current.id,
            actorName: current.name,
            diceRolls: step.diceRolls,
            rollTotal: step.rollTotal,
            pathNodeIds: step.pathNodeIds,
            events: step.turnEvents,
          },
        });
        this.broadcastSnapshot(rt);

        const aiPopup = buildPopupFromEvents(rt.state, step.turnEvents, {}, registry);
        if (aiPopup) {
          this.emit(gameId, { type: 'popup', data: aiPopup });
        }

        const banterMode = rt.state.config.banterMode ?? 'active';
        const reactPromise = generateTurnReaction(
          rt.state,
          current,
          companion,
          provider,
          step.turnEvents,
        ).then((msg) => {
          if (msg) {
            this.pushBanter(rt, msg);
            this.persistRuntime(rt);
          }
        });

        const interjectPromise = orchestrateInterjections({
          state: rt.state,
          actorId: current.id,
          turnEvents: step.turnEvents,
          companions: rt.companions,
          getProvider: (pid) => this.store.getProvider(pid),
          cooldownMap: rt.cooldownMap,
          banterMode,
          onMessage: (msg) => {
            this.pushBanter(rt, msg);
            this.persistRuntime(rt);
          },
        });

        const postWait =
          this.aiPostAnimDelayMs > 0
            ? Math.max(this.aiPostAnimDelayMs, step.pathNodeIds.length * 360 + 1100)
            : 0;

        await Promise.all([
          reactPromise,
          interjectPromise,
          sleep(postWait),
        ]);
      }
      if (rt.state.status === 'finished') {
        await this.ensureEndgameDiaries(gameId);
      }
    } finally {
      rt.aiBusyPlayerId = null;
      rt.aiLoopRunning = false;
      this.emit(gameId, {
        type: 'ai_status',
        data: { playerId: null, status: 'idle' },
      });
      this.broadcastSnapshot(rt);
    }
  }

  submitHumanChat(
    gameId: string,
    text: string,
    mentionPlayerIds?: string[],
  ): BanterMessage {
    const rt = this.getOrLoadRuntime(gameId);
    if (!rt) {
      throw new Error(`Room not found: ${gameId}`);
    }
    const human =
      rt.state.players.find((p) => p.isHuman) ?? rt.state.players[0];

    const humanMsg: BanterMessage = {
      id: `msg_${randomUUID().slice(0, 8)}`,
      round: rt.state.round,
      turnSeq: rt.state.seq,
      playerId: human.id,
      playerName: human.name,
      color: human.color,
      avatarEmoji: '🌟',
      isHuman: true,
      kind: 'human_chat',
      mood: 'calm',
      text: text.trim(),
      createdAt: new Date().toISOString(),
    };

    this.pushBanter(rt, humanMsg);
    this.persistRuntime(rt);

    // Non-blocking async AI replies (pauseOnHumanChat is false by default)
    void replyToHumanBanter({
      state: rt.state,
      humanPlayer: human,
      humanMsg,
      recentBanter: rt.banter,
      companions: rt.companions,
      getProvider: (pid) => this.store.getProvider(pid),
      mentionPlayerIds,
      onMessage: (msg) => {
        this.pushBanter(rt, msg);
        this.persistRuntime(rt);
      },
    });

    return humanMsg;
  }

  deleteRoom(gameId: string): boolean {
    this.rooms.delete(gameId);
    return this.store.deleteRoom(gameId);
  }
}
