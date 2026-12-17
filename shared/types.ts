export type GameMode = 'star_rush' | 'star_tycoon';

export type DiceMode = '1d6' | '2d6' | '1d8';

export type MoonPhase = 'new_moon' | 'waxing' | 'full_moon_tide';

export type TileType =
  | 'start'
  | 'coin_bonus'
  | 'coin_loss'
  | 'property'
  | 'event'
  | 'shop'
  | 'item_gain'
  | 'matchmaker'
  | 'portal'
  | 'junction'
  | 'tax';

export type ItemCategory = 'movement' | 'mischief' | 'economy' | 'counter' | 'social';

export type ItemTiming = 'before_roll' | 'counter';

export type EventScope = 'personal' | 'global' | 'moon_tide';

export type TargetSelector =
  | 'self'
  | 'other_player'
  | 'richest_other'
  | 'married_couple'
  | 'single_other'
  | 'all_players'
  | 'current_node';

export type EffectOp =
  | {
      type: 'delta_coins';
      target: 'actor' | 'target' | 'all_others' | 'all';
      amount: number;
      scaleWithMoonTide?: boolean;
      counterable?: boolean;
    }
  | {
      type: 'transfer_coins';
      from: 'actor' | 'target';
      to: 'actor' | 'target';
      amount?: number;
      percentOfSource?: number;
      minAmount?: number;
      maxAmount?: number;
      counterable?: boolean;
    }
  | {
      type: 'redistribute_coins';
      target: 'actor_and_target' | 'all';
      counterable?: boolean;
    }
  | {
      type: 'grant_star';
      target: 'actor' | 'target';
      amount: number;
    }
  | {
      type: 'draw_item';
      target: 'actor' | 'target' | 'all';
      count: number;
      category?: ItemCategory;
    }
  | {
      type: 'steal_item';
      from: 'target';
      to: 'actor';
      counterable?: boolean;
    }
  | {
      type: 'move_steps';
      target: 'actor' | 'target';
      steps: number;
    }
  | {
      type: 'teleport_random';
      target: 'actor' | 'target';
    }
  | {
      type: 'swap_positions';
      a: 'actor';
      b: 'target';
      counterable?: boolean;
    }
  | {
      type: 'override_dice';
      value: number;
    }
  | {
      type: 'dice_bonus';
      diceCountDelta: number;
    }
  | {
      type: 'place_trap';
      trapType: 'roadblock' | 'tax_mine';
      amount?: number;
    }
  | {
      type: 'apply_modifier';
      target: 'actor' | 'target';
      modifierKind: 'rent_shield' | 'coin_multiplier' | 'gag_curse' | 'jinx_spirit';
      value: number;
      durationRounds: number;
      label: string;
    }
  | {
      type: 'propose_marriage';
      withTarget: true;
    }
  | {
      type: 'divorce_split';
      forcedByThirdParty: boolean;
    }
  | {
      type: 'grant_wedding_bonus';
      amountEach: number;
    }
  | {
      type: 'marry_nearest';
      bonusEach?: number;
    }
  | {
      type: 'divorce_equal';
      forcedByThirdParty: boolean;
    }
  | {
      type: 'apply_jinx_spirit';
      penaltyPerTurn: number;
      durationRounds: number;
    }
  | {
      type: 'lottery_enter';
      ticketCost: number;
    }
  | {
      type: 'lottery_draw';
      baseJackpot: number;
    }
  | {
      type: 'gossip_payout';
      amount: number;
      marryIfNegative?: boolean;
    }
  | {
      type: 'remarry_alimony_audit';
      amount: number;
    }
  | {
      type: 'trio_harmony_bonus';
      amountEach: number;
    };

export interface ZoneDef {
  id: string;
  name: string;
  color: string;
}

export interface TilePoolEntry {
  tileType: TileType;
  weight: number;
  namePool: string[];
  zoneIds?: string[];
  baseAmount?: number;
  priceRange?: [number, number];
  rentRatio?: number;
}

export interface AnchorNodeDef {
  id: string;
  name: string;
  tileType: TileType;
  zone?: string;
  price?: number;
  baseRent?: number;
  baseAmount?: number;
  portalPairKey?: string;
  isJunction?: boolean;
  tags?: string[];
}

export interface ElasticSegmentDef {
  id: string;
  fromAnchorId: string;
  toAnchorId: string;
  weight: number;
  minFill: number;
  pool: TilePoolEntry[];
}

export interface MapTemplate {
  id: string;
  name: string;
  description: string;
  layoutShape: 'ring' | 'figure8';
  minNodes: number;
  maxNodes: number;
  defaultNodes: number;
  stepSize: number;
  zones: ZoneDef[];
  anchors: AnchorNodeDef[];
  segments: ElasticSegmentDef[];
  /** Optional explicit extra directed edges between anchors (used for figure8 junctions). */
  junctionBranches?: {
    fromAnchorId: string;
    branchToAnchorId: string;
  }[];
}

export interface BoardNode {
  id: string;
  index: number;
  name: string;
  tileType: TileType;
  nextIds: string[];
  position: { x: number; y: number };
  zone?: string;
  price?: number;
  baseRent?: number;
  baseAmount?: number;
  portalTargetId?: string;
  ownerId: string | null;
  level: number; // 0 = unowned, 1..3 = star tower level
  tags: string[];
}

export interface BoardGraph {
  templateId: string;
  name: string;
  layoutShape: 'ring' | 'figure8';
  startNodeId: string;
  zones: Record<string, ZoneDef>;
  nodes: Record<string, BoardNode>;
  nodeOrder: string[];
}

export interface ItemDef {
  id: string;
  name: string;
  description: string;
  category: ItemCategory;
  timing: ItemTiming;
  shopCost: number;
  targetSelector: TargetSelector;
  counterKind?: 'shield' | 'reflect';
  effects: EffectOp[];
  dramaScore: number;
  banterHints: string[];
}

export interface EventDef {
  id: string;
  title: string;
  description: string;
  scope: EventScope;
  weight: number;
  effects: EffectOp[];
  dramaScore: number;
  banterHints: string[];
  requiresWorldTag?: string;
  boostWorldTag?: { tag: string; multiplier: number };
  setsWorldTag?: { tag: string; label: string; durationRounds: number };
  clearsWorldTag?: string;
  chainHint?: string;
  showPopup?: boolean;
}

export type BanterMode = 'quiet' | 'active' | 'chaotic';

export interface RulesetConfig {
  mode: GameMode;
  mapTemplateId: string;
  nodeCount: number;
  maxRounds: number;
  targetStars: number;
  starCost: number;
  targetNetWorth: number;
  startingCoins: number;
  startingItems: number;
  maxHandSize: number;
  lapBonus: number;
  diceMode: DiceMode;
  moonTideLastRounds: number;
  enableMarriage: boolean;
  weddingGiftPerGuest: number;
  maxWeddingGiftsPerPlayer: number;
  marriageCooldownRounds: number;
  divorceInitiatorPenalty: number;
  bailoutCoins: number;
  pauseOnHumanChat: boolean;
  banterMode?: BanterMode;
  remarryFaultShareMultiplier?: number;
}

export interface RulesetPreset {
  id: string;
  name: string;
  description: string;
  estimatedMinutes: [number, number];
  config: Partial<RulesetConfig>;
}

export interface ActiveModifier {
  id: string;
  kind: 'rent_shield' | 'coin_multiplier' | 'gag_curse' | 'jinx_spirit';
  value: number;
  expiresAfterRound: number;
  label: string;
  sourcePlayerId?: string;
}

export interface MarriageGroup {
  id: string;
  memberIds: string[];
  formedRound: number;
}

export interface WorldTagEntry {
  tag: string;
  label: string;
  expiresAfterRound: number;
  actorId?: string;
}

export interface PlacedTrap {
  id: string;
  nodeId: string;
  ownerId: string;
  trapType: 'roadblock' | 'tax_mine';
  amount: number;
}

export interface ActiveFlag {
  kind: 'high_roll' | 'get_star' | 'safe_turn';
  boastLine: string;
  round: number;
  startCoins: number;
  startStars: number;
}

export interface PlayerMatchStats {
  starsBought: number;
  rentPaid: number;
  rentCollected: number;
  rentWaivedForPartner: number;
  itemsUsed: number;
  trapsTriggeredByOthers: number;
  flagsBackfired: number;
  marriagesCount: number;
  divorcesCount: number;
  weddingGiftsCollected: number;
  bailoutsReceived: number;
}

export interface PlayerState {
  id: string;
  name: string;
  isHuman: boolean;
  companionId?: string;
  color: string;
  nodeId: string;
  coins: number;
  stars: number;
  hand: string[];
  partnerId: string | null;
  partnerIds: string[];
  marriageCooldownUntilRound: number;
  weddingGiftsReceived: number;
  pendingDiceOverride: number | null;
  pendingExtraDice: number;
  modifiers: ActiveModifier[];
  activeFlag: ActiveFlag | null;
  grudges: Record<string, number>;
  stats: PlayerMatchStats;
}

export type CausalCategory =
  | 'dice'
  | 'star'
  | 'rent'
  | 'item'
  | 'trap'
  | 'event'
  | 'marriage'
  | 'divorce'
  | 'flag_backfire'
  | 'bailout'
  | 'lap'
  | 'property'
  | 'game_end';

export interface CausalRecord {
  id: string;
  round: number;
  turnOwnerId: string;
  actorId: string;
  targetIds: string[];
  category: CausalCategory;
  summary: string;
  coinDeltas: Record<string, number>;
  starDeltas: Record<string, number>;
  dramaScore: number;
  tags: string[];
}

export interface TurnDecision {
  openingLine?: string;
  flagIntent?: 'high_roll' | 'get_star' | 'safe_turn' | null;
  useItemId?: string | null;
  itemTargetId?: string | null;
  itemTargetNodeId?: string | null;
  itemDiceValue?: number | null;
  voluntaryMarriageTargetId?: string | null;
  voluntaryDivorce?: boolean;
  /** Map from junction nodeId -> chosen next nodeId */
  branchChoices?: Record<string, string>;
  buyStarIfAffordable?: boolean;
  buyShopItemId?: string | null;
  buyOrUpgradeProperty?: boolean;
  matchmakerProposeTargetId?: string | null;
  acceptMarriageFromId?: string | null;
}

export interface StandingEntry {
  playerId: string;
  name: string;
  stars: number;
  coins: number;
  netWorth: number;
  rank: number;
}

export interface GameState {
  gameId: string;
  seed: number;
  rngState: number;
  config: RulesetConfig;
  board: BoardGraph;
  players: PlayerState[];
  marriages: MarriageGroup[];
  worldTags: WorldTagEntry[];
  lotteryPot: number;
  lastRemarrierId: string | null;
  currentPlayerIndex: number;
  round: number;
  moonPhase: MoonPhase;
  starAltarNodeId: string | null;
  traps: PlacedTrap[];
  ledger: CausalRecord[];
  status: 'playing' | 'finished';
  winnerId: string | null;
  winReason: string | null;
  standings: StandingEntry[];
  seq: number;
}

export interface PlayerPublicSummary {
  id: string;
  name: string;
  isHuman: boolean;
  companionId?: string;
  color: string;
  nodeId: string;
  coins: number;
  stars: number;
  netWorth: number;
  handCount: number;
  hand: string[] | null; // null for other players
  partnerId: string | null;
  partnerIds: string[];
  marriageCooldownUntilRound: number;
  pendingDiceOverride: number | null;
  pendingExtraDice: number;
  topGrudgeName?: string | null;
  topGrudgeValue?: number;
  modifiers: ActiveModifier[];
  stats: PlayerMatchStats;
}

export interface PlayerPublicView {
  gameId: string;
  viewerId: string;
  config: RulesetConfig;
  board: BoardGraph;
  players: PlayerPublicSummary[];
  marriages: MarriageGroup[];
  worldTags: WorldTagEntry[];
  lotteryPot: number;
  currentPlayerIndex: number;
  round: number;
  moonPhase: MoonPhase;
  starAltarNodeId: string | null;
  /** Hides secret tax_mine traps not owned by viewerId */
  visibleTraps: PlacedTrap[];
  recentLedger: CausalRecord[];
  status: 'playing' | 'finished';
  winnerId: string | null;
  winReason: string | null;
  standings: StandingEntry[];
}

export type ProviderKind =
  | 'openai_compat'
  | 'openai_responses'
  | 'deepseek'
  | 'bailian'
  | 'gemini'
  | 'ollama'
  | 'mock';

export type ReasoningEffort =
  | 'default'
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high';

export interface ProviderConfig {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  proxyUrl?: string;
  reasoningEffort?: ReasoningEffort;
  extraHeaders?: Record<string, string>;
  createdAt: string;
}

export interface ProviderInput {
  id?: string;
  name: string;
  kind: ProviderKind;
  baseUrl?: string;
  apiKey?: string;
  defaultModel: string;
  proxyUrl?: string;
  reasoningEffort?: ReasoningEffort;
}

export interface ProviderPublicView {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  defaultModel: string;
  proxyUrl: string;
  reasoningEffort: ReasoningEffort;
  hasKey: boolean;
  keyLast4: string;
  createdAt: string;
}

export type CompanionExpression =
  | 'smile'
  | 'calm'
  | 'surprised'
  | 'shy'
  | 'pout'
  | 'laugh'
  | 'serious'
  | 'aggrieved';

export type CompanionAction =
  | 'idle'
  | 'bounce'
  | 'giggle'
  | 'blush'
  | 'shock'
  | 'pout_shake'
  | 'smug_nod'
  | 'sigh';

export interface CompanionPreset {
  id: string;
  name: string;
  avatarEmoji: string;
  color: string;
  tagline: string;
  persona: string;
  sourceFile?: string;
  avatarUrl?: string;
  portraitUrl?: string;
  expressions?: Partial<Record<CompanionExpression, string>>;
  isCustom?: boolean;
}

export interface CompanionRuntimeConfig {
  id: string;
  name: string;
  avatarEmoji: string;
  color: string;
  persona: string;
  providerId: string;
  model: string;
  fastModel?: string;
  avatarUrl?: string;
  portraitUrl?: string;
  expressions?: Partial<Record<CompanionExpression, string>>;
}

export type BanterKind =
  | 'boast'
  | 'reaction'
  | 'interjection'
  | 'human_chat'
  | 'human_reply'
  | 'system_highlight';

export type BanterMood =
  | 'smug'
  | 'salty'
  | 'sweet'
  | 'shocked'
  | 'teasing'
  | 'calm';

export interface BanterMessage {
  id: string;
  round: number;
  turnSeq: number;
  playerId: string;
  playerName: string;
  color: string;
  avatarEmoji?: string;
  isHuman: boolean;
  kind: BanterKind;
  mood: BanterMood;
  expression?: CompanionExpression;
  action?: CompanionAction;
  text: string;
  replyToPlayerId?: string;
  createdAt: string;
}

export interface RoomMeta {
  gameId: string;
  title: string;
  mode: GameMode;
  mapName: string;
  nodeCount: number;
  round: number;
  maxRounds: number;
  status: 'playing' | 'finished';
  playerNames: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EndgameAward {
  id: string;
  title: string;
  emoji: string;
  winnerId: string;
  winnerName: string;
  reason: string;
}

export interface QuickBoastOption {
  label: string;
  text: string;
  flagIntent: 'high_roll' | 'get_star' | 'safe_turn' | null;
}

export interface TurnAnimPayload {
  actorId: string;
  actorName: string;
  diceRolls: number[];
  rollTotal: number;
  pathNodeIds: string[];
  events: CausalRecord[];
}

export interface WheelMemoryRecord {
  gameId: string;
  companionId: string;
  companionName: string;
  playedAt: string;
  mode: GameMode;
  placement: number;
  winnerName: string;
  stars: number;
  coins: number;
  partnerNames: string[];
  awards: string[];
  highlights: string[];
  diaryMarkdown: string;
}

export interface SillyTavernLorebook {
  entries: Record<
    string,
    {
      uid: number;
      key: string[];
      keysecondary: string[];
      comment: string;
      content: string;
      constant: boolean;
      selective: boolean;
      order: number;
      position: number;
      disable: boolean;
    }
  >;
}

export interface RoomSnapshotResponse {
  meta: RoomMeta;
  view: PlayerPublicView;
  companions: CompanionRuntimeConfig[];
  banter: BanterMessage[];
  quickBoasts: QuickBoastOption[];
  quickChats: string[];
  aiBusyPlayerId: string | null;
  awards: EndgameAward[];
  diaries?: WheelMemoryRecord[];
}

export type PreRollAction =
  | {
      kind: 'use_item';
      itemId: string;
      targetId?: string | null;
      diceValue?: number | null;
    }
  | { kind: 'divorce' };

export interface EventPopupPayload {
  id: string;
  kind:
    | 'item'
    | 'event'
    | 'marriage'
    | 'remarry'
    | 'divorce'
    | 'counter'
    | 'flag_backfire'
    | 'chain';
  title: string;
  emoji: string;
  subtitle?: string;
  description: string;
  chainHint?: string;
  coinDeltas: { playerName: string; delta: number }[];
  tone: 'gold' | 'rose' | 'cyan' | 'danger' | 'purple';
}

export type WsServerEvent =
  | { type: 'snapshot'; data: RoomSnapshotResponse }
  | { type: 'banter'; data: BanterMessage }
  | { type: 'ai_status'; data: { playerId: string | null; status: string } }
  | { type: 'turn_anim'; data: TurnAnimPayload }
  | { type: 'popup'; data: EventPopupPayload };
