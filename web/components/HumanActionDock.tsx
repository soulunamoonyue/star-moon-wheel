import { Dices, HeartCrack, Sparkles, Wand2 } from 'lucide-react';
import { useState } from 'react';
import type {
  ItemDef,
  PlayerPublicSummary,
  PlayerPublicView,
  PreRollAction,
  QuickBoastOption,
  TurnDecision,
} from '../../shared/types';

interface HumanActionDockProps {
  view: PlayerPublicView;
  human: PlayerPublicSummary;
  itemCatalog: ItemDef[];
  quickBoasts: QuickBoastOption[];
  busy: boolean;
  onPreAction: (action: PreRollAction) => Promise<void>;
  onSubmitTurn: (decision: TurnDecision) => Promise<void>;
}

export function HumanActionDock({
  view,
  human,
  itemCatalog,
  quickBoasts,
  busy,
  onPreAction,
  onSubmitTurn,
}: HumanActionDockProps) {
  const isMyTurn =
    view.status === 'playing' &&
    view.players[view.currentPlayerIndex]?.id === human.id;

  const [openingLine, setOpeningLine] = useState('');
  const [flagIntent, setFlagIntent] = useState<
    'high_roll' | 'get_star' | 'safe_turn' | null
  >(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [itemTargetId, setItemTargetId] = useState<string>('');
  const maxDice =
    view.config.diceMode === '2d6' ? 12 : view.config.diceMode === '1d8' ? 8 : 6;
  const [selectedDiceValue, setSelectedDiceValue] = useState<number>(() =>
    Math.min(6, maxDice),
  );
  const [buyStarIfAffordable, setBuyStarIfAffordable] = useState(true);
  const [buyOrUpgradeProperty, setBuyOrUpgradeProperty] = useState(true);
  const [proposeTargetId, setProposeTargetId] = useState<string>('');
  const [branchChoices, setBranchChoices] = useState<Record<string, string>>({});

  const others = view.players.filter((p) => p.id !== human.id);
  const junctions = view.board.nodeOrder
    .map((id) => view.board.nodes[id])
    .filter((n) => n.nextIds.length > 1);

  const selectedItemDef = selectedItemId
    ? itemCatalog.find((i) => i.id === selectedItemId)
    : undefined;

  const needsTargetPlayer =
    selectedItemDef &&
    selectedItemDef.targetSelector !== 'self' &&
    selectedItemDef.targetSelector !== 'current_node' &&
    selectedItemDef.targetSelector !== 'all_players';

  const needsDiceValue =
    selectedItemDef?.effects.some((op) => op.type === 'override_dice') ?? false;

  const handleUseItemNow = async () => {
    if (!selectedItemId || !selectedItemDef) return;
    const fallbackTarget = itemTargetId || others[0]?.id || undefined;
    await onPreAction({
      kind: 'use_item',
      itemId: selectedItemId,
      targetId: needsTargetPlayer ? fallbackTarget : undefined,
      diceValue: needsDiceValue
        ? Math.max(1, Math.min(maxDice, selectedDiceValue))
        : undefined,
    });
    setSelectedItemId(null);
  };

  const handleDivorceNow = async () => {
    await onPreAction({ kind: 'divorce' });
  };

  const handleRoll = async () => {
    await onSubmitTurn({
      openingLine: openingLine.trim() || undefined,
      flagIntent,
      matchmakerProposeTargetId: proposeTargetId || undefined,
      branchChoices,
      buyStarIfAffordable,
      buyOrUpgradeProperty,
    });
    setOpeningLine('');
    setFlagIntent(null);
    setSelectedItemId(null);
  };

  if (view.status === 'finished') {
    return (
      <div className="action-dock" style={{ textAlign: 'center', padding: 14 }}>
        <strong>🏆 {view.winReason}</strong>
      </div>
    );
  }

  return (
    <div className="action-dock">
      {/* Section 1: Standalone Pre-Roll Item & Social Action Bar */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          paddingBottom: 7,
          borderBottom: '1px solid rgba(148,163,184,0.16)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--star-cyan)', fontWeight: 700 }}>
              🎒 道具栏 ({human.hand?.length ?? 0}/{view.config.maxHandSize})：
            </span>
            {(human.hand ?? []).length === 0 ? (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>暂无手牌</span>
            ) : (
              (human.hand ?? []).map((itemId, idx) => {
                const def = itemCatalog.find((i) => i.id === itemId);
                const isCounter = def?.timing === 'counter';
                const selected = selectedItemId === itemId;
                return (
                  <button
                    key={`${itemId}_${idx}`}
                    type="button"
                    className="btn btn-sm"
                    disabled={!isMyTurn || busy || isCounter}
                    title={def?.description}
                    onClick={() => setSelectedItemId(selected ? null : itemId)}
                    style={{
                      borderColor: selected
                        ? 'var(--star-cyan)'
                        : isCounter
                          ? 'rgba(52, 211, 153, 0.45)'
                          : 'var(--border)',
                      background: selected ? 'rgba(56, 189, 248, 0.22)' : undefined,
                    }}
                  >
                    <Sparkles size={11} />
                    {def?.name ?? itemId}
                    {isCounter ? ' (自动反制)' : ''}
                  </button>
                );
              })
            )}

            {human.pendingDiceOverride !== null && (
              <span className="badge badge-gold">
                🎲 本回合必出 {human.pendingDiceOverride} 点
              </span>
            )}
            {human.pendingExtraDice > 0 && (
              <span className="badge badge-gold">
                ⚡ 本回合 +{human.pendingExtraDice} 颗骰子
              </span>
            )}
          </div>

          {view.config.enableMarriage && human.partnerIds.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={!isMyTurn || busy}
              onClick={() => void handleDivorceNow()}
              title="立即和平解除婚约，所有成员现金正常平均分"
            >
              <HeartCrack size={13} />
              和平离婚（均分家产）
            </button>
          )}
        </div>

        {selectedItemDef && isMyTurn && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 10px',
              borderRadius: 9,
              background: 'rgba(56, 189, 248, 0.1)',
              border: '1px solid rgba(56, 189, 248, 0.3)',
            }}
          >
            <div style={{ fontSize: 12, color: '#e0f2fe', flex: '1 1 220px' }}>
              <strong>【{selectedItemDef.name}】</strong>
              {selectedItemDef.description}
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {needsDiceValue && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 11.5, color: '#bae6fd', fontWeight: 600 }}>
                    自选点数：
                  </span>
                  {Array.from({ length: maxDice }, (_, i) => i + 1).map((val) => (
                    <button
                      key={val}
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setSelectedDiceValue(val)}
                      style={{
                        minWidth: 26,
                        padding: '2px 6px',
                        borderColor:
                          selectedDiceValue === val
                            ? 'var(--moon-gold)'
                            : 'var(--border)',
                        background:
                          selectedDiceValue === val
                            ? 'rgba(246, 196, 83, 0.25)'
                            : undefined,
                        color:
                          selectedDiceValue === val ? 'var(--moon-gold)' : undefined,
                      }}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              )}
              {needsTargetPlayer && (
                <select
                  className="select"
                  style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                  value={itemTargetId || others[0]?.id || ''}
                  onChange={(e) => setItemTargetId(e.target.value)}
                >
                  {others.map((o) => (
                    <option key={o.id} value={o.id}>
                      目标: {o.name} (⭐{o.stars} 💰{o.coins}
                      {o.partnerIds.length > 0 ? ' · 已婚' : ''})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={busy}
                onClick={() => void handleUseItemNow()}
              >
                <Wand2 size={13} />
                立即使用道具
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Boast/Flag & Standalone Roll Dice Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--moon-gold)', fontWeight: 700 }}>
          开场大话 / 立Flag：
        </span>
        {quickBoasts.map((b) => (
          <button
            key={b.label}
            type="button"
            className="btn btn-sm"
            disabled={!isMyTurn || busy}
            onClick={() => {
              setOpeningLine(b.text);
              setFlagIntent(b.flagIntent);
            }}
            style={{
              borderColor:
                openingLine === b.text ? 'var(--moon-gold)' : 'var(--border)',
              background:
                openingLine === b.text ? 'rgba(246,196,83,0.18)' : undefined,
            }}
          >
            {b.label}
          </button>
        ))}
        <input
          className="input"
          style={{ flex: '1 1 160px', padding: '5px 9px' }}
          disabled={!isMyTurn || busy}
          value={openingLine}
          onChange={(e) => setOpeningLine(e.target.value)}
          placeholder="或自己输一句开场大话（≤40字）…"
          maxLength={40}
        />
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 10,
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            alignItems: 'center',
            fontSize: 12,
          }}
        >
          {view.config.mode === 'star_rush' && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={buyStarIfAffordable}
                onChange={(e) => setBuyStarIfAffordable(e.target.checked)}
              />
              <span>够币路过摘星台自动买星({view.config.starCost}💰)</span>
            </label>
          )}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={buyOrUpgradeProperty}
              onChange={(e) => setBuyOrUpgradeProperty(e.target.checked)}
            />
            <span>路过空地自动买地/升级</span>
          </label>

          {view.config.enableMarriage && (
            <select
              className="select"
              style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
              value={proposeTargetId}
              onChange={(e) => setProposeTargetId(e.target.value)}
              title="踩中月老星亭时的对象选择"
            >
              <option value="">💍 踩月老自动牵最近的人（含三人/重婚）</option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  💍 踩月老指定: {s.name}
                  {s.partnerIds.length > 0 ? ' (已婚·可触发移情)' : ''}
                </option>
              ))}
            </select>
          )}

          {junctions.map((j) => (
            <select
              key={j.id}
              className="select"
              style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
              value={branchChoices[j.id] ?? j.nextIds[0]}
              onChange={(e) =>
                setBranchChoices((prev) => ({ ...prev, [j.id]: e.target.value }))
              }
            >
              {j.nextIds.map((nid, idx) => (
                <option key={nid} value={nid}>
                  🔀 {j.name} 路线{idx + 1}→{view.board.nodes[nid]?.name}
                </option>
              ))}
            </select>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={!isMyTurn || busy}
          onClick={() => void handleRoll()}
          style={{ padding: '9px 22px', fontSize: 14 }}
        >
          <Dices size={17} />
          {busy
            ? 'AI 伴侣行动中…'
            : isMyTurn
              ? `掷骰前行 (${view.config.diceMode})`
              : `等待 ${view.players[view.currentPlayerIndex]?.name}…`}
        </button>
      </div>
    </div>
  );
}
