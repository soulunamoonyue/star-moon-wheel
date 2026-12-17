import { z } from 'zod';

export const GameModeSchema = z.enum(['star_rush', 'star_tycoon']);
export const DiceModeSchema = z.enum(['1d6', '2d6', '1d8']);
export const TileTypeSchema = z.enum([
  'start',
  'coin_bonus',
  'coin_loss',
  'property',
  'event',
  'shop',
  'item_gain',
  'matchmaker',
  'portal',
  'junction',
  'tax',
]);

export const ItemCategorySchema = z.enum([
  'movement',
  'mischief',
  'economy',
  'counter',
  'social',
]);

export const TargetSelectorSchema = z.enum([
  'self',
  'other_player',
  'richest_other',
  'married_couple',
  'single_other',
  'all_players',
  'current_node',
]);

export const EffectOpSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('delta_coins'),
    target: z.enum(['actor', 'target', 'all_others', 'all']),
    amount: z.number(),
    scaleWithMoonTide: z.boolean().optional(),
    counterable: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('transfer_coins'),
    from: z.enum(['actor', 'target']),
    to: z.enum(['actor', 'target']),
    amount: z.number().optional(),
    percentOfSource: z.number().min(0).max(1).optional(),
    minAmount: z.number().optional(),
    maxAmount: z.number().optional(),
    counterable: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('redistribute_coins'),
    target: z.enum(['actor_and_target', 'all']),
    counterable: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('grant_star'),
    target: z.enum(['actor', 'target']),
    amount: z.number().int(),
  }),
  z.object({
    type: z.literal('draw_item'),
    target: z.enum(['actor', 'target', 'all']),
    count: z.number().int().min(1),
    category: ItemCategorySchema.optional(),
  }),
  z.object({
    type: z.literal('steal_item'),
    from: z.literal('target'),
    to: z.literal('actor'),
    counterable: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('move_steps'),
    target: z.enum(['actor', 'target']),
    steps: z.number().int(),
  }),
  z.object({
    type: z.literal('teleport_random'),
    target: z.enum(['actor', 'target']),
  }),
  z.object({
    type: z.literal('swap_positions'),
    a: z.literal('actor'),
    b: z.literal('target'),
    counterable: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('override_dice'),
    value: z.number().int().min(1).max(12),
  }),
  z.object({
    type: z.literal('dice_bonus'),
    diceCountDelta: z.number().int().min(1).max(2),
  }),
  z.object({
    type: z.literal('place_trap'),
    trapType: z.enum(['roadblock', 'tax_mine']),
    amount: z.number().optional(),
  }),
  z.object({
    type: z.literal('apply_modifier'),
    target: z.enum(['actor', 'target']),
    modifierKind: z.enum(['rent_shield', 'coin_multiplier', 'gag_curse', 'jinx_spirit']),
    value: z.number(),
    durationRounds: z.number().int().min(1),
    label: z.string().min(1),
  }),
  z.object({
    type: z.literal('propose_marriage'),
    withTarget: z.literal(true),
  }),
  z.object({
    type: z.literal('divorce_split'),
    forcedByThirdParty: z.boolean(),
  }),
  z.object({
    type: z.literal('grant_wedding_bonus'),
    amountEach: z.number().min(0),
  }),
  z.object({
    type: z.literal('marry_nearest'),
    bonusEach: z.number().min(0).optional(),
  }),
  z.object({
    type: z.literal('divorce_equal'),
    forcedByThirdParty: z.boolean(),
  }),
  z.object({
    type: z.literal('apply_jinx_spirit'),
    penaltyPerTurn: z.number().min(0),
    durationRounds: z.number().int().min(1),
  }),
  z.object({
    type: z.literal('lottery_enter'),
    ticketCost: z.number().min(0),
  }),
  z.object({
    type: z.literal('lottery_draw'),
    baseJackpot: z.number().min(0),
  }),
  z.object({
    type: z.literal('gossip_payout'),
    amount: z.number().min(0),
    marryIfNegative: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('remarry_alimony_audit'),
    amount: z.number().min(0),
  }),
  z.object({
    type: z.literal('trio_harmony_bonus'),
    amountEach: z.number().min(0),
  }),
]);

export const ZoneDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  color: z.string().min(1),
});

export const TilePoolEntrySchema = z.object({
  tileType: TileTypeSchema,
  weight: z.number().positive(),
  namePool: z.array(z.string().min(1)).min(1),
  zoneIds: z.array(z.string()).optional(),
  baseAmount: z.number().optional(),
  priceRange: z.tuple([z.number(), z.number()]).optional(),
  rentRatio: z.number().positive().optional(),
});

export const AnchorNodeDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  tileType: TileTypeSchema,
  zone: z.string().optional(),
  price: z.number().optional(),
  baseRent: z.number().optional(),
  baseAmount: z.number().optional(),
  portalPairKey: z.string().optional(),
  isJunction: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
});

export const ElasticSegmentDefSchema = z.object({
  id: z.string().min(1),
  fromAnchorId: z.string().min(1),
  toAnchorId: z.string().min(1),
  weight: z.number().positive(),
  minFill: z.number().int().min(0),
  pool: z.array(TilePoolEntrySchema).min(1),
});

export const MapTemplateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  layoutShape: z.enum(['ring', 'figure8']),
  minNodes: z.number().int().min(8),
  maxNodes: z.number().int().max(64),
  defaultNodes: z.number().int().min(8),
  stepSize: z.number().int().min(1),
  zones: z.array(ZoneDefSchema).min(1),
  anchors: z.array(AnchorNodeDefSchema).min(4),
  segments: z.array(ElasticSegmentDefSchema).min(4),
  junctionBranches: z
    .array(
      z.object({
        fromAnchorId: z.string().min(1),
        branchToAnchorId: z.string().min(1),
      }),
    )
    .optional(),
});

export const ItemDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  category: ItemCategorySchema,
  timing: z.enum(['before_roll', 'counter']),
  shopCost: z.number().min(0),
  targetSelector: TargetSelectorSchema,
  counterKind: z.enum(['shield', 'reflect']).optional(),
  effects: z.array(EffectOpSchema).min(1),
  dramaScore: z.number().min(0).max(100),
  banterHints: z.array(z.string()),
});

export const EventDefSchema = z.object({
  id: z.string().min(1),
  title: stringOrNonEmpty(),
  description: z.string(),
  scope: z.enum(['personal', 'global', 'moon_tide']),
  weight: z.number().positive(),
  effects: z.array(EffectOpSchema).min(1),
  dramaScore: z.number().min(0).max(100),
  banterHints: z.array(z.string()),
  requiresWorldTag: z.string().optional(),
  boostWorldTag: z
    .object({ tag: z.string().min(1), multiplier: z.number().positive() })
    .optional(),
  setsWorldTag: z
    .object({
      tag: z.string().min(1),
      label: z.string().min(1),
      durationRounds: z.number().int().min(1),
    })
    .optional(),
  clearsWorldTag: z.string().optional(),
  chainHint: z.string().optional(),
  showPopup: z.boolean().optional(),
});

function stringOrNonEmpty() {
  return z.string().min(1);
}

export const BanterModeSchema = z.enum(['quiet', 'active', 'chaotic']);

export const RulesetConfigSchema = z.object({
  mode: GameModeSchema,
  mapTemplateId: z.string().min(1),
  nodeCount: z.number().int().min(8).max(64),
  maxRounds: z.number().int().min(4).max(40),
  targetStars: z.number().int().min(1).max(10),
  starCost: z.number().int().min(50),
  targetNetWorth: z.number().int().min(200),
  startingCoins: z.number().int().min(50),
  startingItems: z.number().int().min(0).max(6),
  maxHandSize: z.number().int().min(1).max(10),
  lapBonus: z.number().int().min(20),
  diceMode: DiceModeSchema,
  moonTideLastRounds: z.number().int().min(0).max(10),
  enableMarriage: z.boolean(),
  weddingGiftPerGuest: z.number().int().min(0),
  maxWeddingGiftsPerPlayer: z.number().int().min(0),
  marriageCooldownRounds: z.number().int().min(0),
  divorceInitiatorPenalty: z.number().int().min(0),
  bailoutCoins: z.number().int().min(20),
  pauseOnHumanChat: z.boolean(),
  banterMode: BanterModeSchema.optional(),
  remarryFaultShareMultiplier: z.number().min(0.2).max(1).optional(),
});

export const RulesetPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  estimatedMinutes: z.tuple([z.number(), z.number()]),
  config: RulesetConfigSchema.partial(),
});

export const ProviderKindSchema = z.enum([
  'openai_compat',
  'openai_responses',
  'deepseek',
  'bailian',
  'gemini',
  'ollama',
  'mock',
]);

export const ReasoningEffortSchema = z.enum([
  'default',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
]);

export const ProviderInputSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(60),
  kind: ProviderKindSchema,
  baseUrl: z.string().optional().default(''),
  apiKey: z.string().optional().default(''),
  defaultModel: z.string().min(1),
  proxyUrl: z.string().optional().default(''),
  reasoningEffort: ReasoningEffortSchema.optional().default('default'),
});

export const CompanionExpressionSchema = z.enum([
  'smile',
  'calm',
  'surprised',
  'shy',
  'pout',
  'laugh',
  'serious',
  'aggrieved',
]);

export const CompanionActionSchema = z.enum([
  'idle',
  'bounce',
  'giggle',
  'blush',
  'shock',
  'pout_shake',
  'smug_nod',
  'sigh',
]);

export const CompanionProfileInputSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(30),
  avatarEmoji: z.string().max(8).default('✨'),
  color: z.string().min(1),
  tagline: z.string().max(120).default('星月伴侣角色'),
  persona: z.string().min(1).max(3000),
  avatarUrl: z.string().optional(),
  portraitUrl: z.string().optional(),
  expressions: z.record(CompanionExpressionSchema, z.string()).optional(),
});

export const CreateRoomBodySchema = z.object({
  title: z.string().min(1).max(60).default('星月之夜'),
  humanName: z.string().min(1).max(20).default('你'),
  presetId: z.string().min(1).default('standard_15_20m'),
  seed: z.number().int().min(1).max(999_999_999).optional(),
  configOverrides: RulesetConfigSchema.partial().optional(),
  companions: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1).max(30),
        avatarEmoji: z.string().max(8).default('✨'),
        color: z.string().min(1),
        persona: z.string().min(1).max(3000),
        providerId: z.string().min(1),
        model: z.string().min(1),
        fastModel: z.string().optional(),
        avatarUrl: z.string().optional(),
        portraitUrl: z.string().optional(),
        expressions: z.record(CompanionExpressionSchema, z.string()).optional(),
      }),
    )
    .min(1)
    .max(5),
});

export const HumanActionBodySchema = z.object({
  openingLine: z.string().max(60).optional(),
  flagIntent: z.enum(['high_roll', 'get_star', 'safe_turn']).nullable().optional(),
  useItemId: z.string().nullable().optional(),
  itemTargetId: z.string().nullable().optional(),
  itemTargetNodeId: z.string().nullable().optional(),
  itemDiceValue: z.number().int().min(1).max(12).nullable().optional(),
  voluntaryMarriageTargetId: z.string().nullable().optional(),
  voluntaryDivorce: z.boolean().optional(),
  branchChoices: z.record(z.string()).optional(),
  buyStarIfAffordable: z.boolean().optional(),
  buyShopItemId: z.string().nullable().optional(),
  buyOrUpgradeProperty: z.boolean().optional(),
  matchmakerProposeTargetId: z.string().nullable().optional(),
  acceptMarriageFromId: z.string().nullable().optional(),
});

export const HumanChatBodySchema = z.object({
  text: z.string().trim().min(1).max(160),
  mentionPlayerIds: z.array(z.string()).optional(),
});

export const PreRollActionBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('use_item'),
    itemId: z.string().min(1),
    targetId: z.string().nullable().optional(),
    diceValue: z.number().int().min(1).max(12).nullable().optional(),
  }),
  z.object({
    kind: z.literal('divorce'),
  }),
]);

export const ContentValidateBodySchema = z.object({
  kind: z.enum(['item', 'event', 'map']),
  payload: z.unknown(),
});
