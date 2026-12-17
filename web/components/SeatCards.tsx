import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import type {
  BanterMessage,
  CompanionAction,
  CompanionExpression,
  CompanionRuntimeConfig,
  PlayerPublicSummary,
  RulesetConfig,
} from '../../shared/types';
import {
  ACTION_META,
  EXPRESSION_META,
  actionFxEmoji,
  actionLabel,
  expressionLabel,
  moodFallbackAction,
  moodFallbackExpression,
  resolveCompanionImage,
} from './companionVisuals';

export interface PlayerVisualState {
  expression: CompanionExpression;
  action: CompanionAction;
  animKey: string;
}

interface SeatCardsProps {
  players: PlayerPublicSummary[];
  companions: CompanionRuntimeConfig[];
  config: RulesetConfig;
  currentPlayerIndex: number;
  aiBusyPlayerId: string | null;
  activeBubbles: Record<string, BanterMessage>;
  playerVisuals?: Record<string, PlayerVisualState>;
  onOpenPortraitModal?: (companion: CompanionRuntimeConfig) => void;
}

const MOOD_EMOJI: Record<BanterMessage['mood'], string> = {
  smug: '😏',
  salty: '😣',
  sweet: '💕',
  shocked: '😲',
  teasing: '😜',
  calm: '💬',
};

export function SeatCards({
  players,
  companions,
  config,
  currentPlayerIndex,
  aiBusyPlayerId,
  activeBubbles,
  playerVisuals = {},
  onOpenPortraitModal,
}: SeatCardsProps) {
  const [inspectComp, setInspectComp] = useState<CompanionRuntimeConfig | null>(
    null,
  );
  const [previewExpr, setPreviewExpr] = useState<CompanionExpression>('smile');
  const [previewAction, setPreviewAction] = useState<CompanionAction>('bounce');
  const [showFullBody, setShowFullBody] = useState(false);

  const openInspector = (comp: CompanionRuntimeConfig) => {
    if (onOpenPortraitModal) {
      onOpenPortraitModal(comp);
      return;
    }
    setInspectComp(comp);
    setPreviewExpr('smile');
    setPreviewAction('idle');
    setShowFullBody(false);
  };

  return (
    <div className="seat-list">
      {players.map((p, idx) => {
        const isTurn = idx === currentPlayerIndex;
        const isBusy = aiBusyPlayerId === p.id;
        const comp = companions.find(
          (c) => c.id === p.companionId || c.name === p.name,
        );
        const partnerNames = p.partnerIds
          .map((pid) => players.find((x) => x.id === pid)?.name)
          .filter(Boolean);
        const bubble = activeBubbles[p.id];
        const vis = playerVisuals[p.id];
        const currentExpr: CompanionExpression =
          bubble?.expression ??
          vis?.expression ??
          (bubble ? moodFallbackExpression(bubble.mood) : 'smile');
        const currentAction: CompanionAction =
          bubble?.action ??
          vis?.action ??
          (bubble ? moodFallbackAction(bubble.mood) : 'idle');

        const spriteUrl = !p.isHuman
          ? resolveCompanionImage(comp, currentExpr)
          : undefined;

        return (
          <div
            key={p.id}
            className={`seat-card ${isTurn ? 'active-turn' : ''}`}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'stretch',
                gap: 10,
              }}
            >
              {/* Animated Portrait / Expression Frame */}
              {!p.isHuman && comp && spriteUrl ? (
                <button
                  type="button"
                  onClick={() => openInspector(comp)}
                  className="seat-portrait-wrap"
                  title="点击欣赏立绘并互动切换表情动作"
                  style={{ borderColor: p.color }}
                >
                  <img
                    key={`${p.id}_${vis?.animKey ?? currentExpr}`}
                    src={spriteUrl}
                    alt={`${p.name}-${currentExpr}`}
                    className={`seat-portrait-img char-anim-${currentAction}`}
                  />
                  {bubble && (
                    <span className="fx-badge">
                      {actionFxEmoji(currentAction)}
                    </span>
                  )}
                </button>
              ) : (
                <div
                  className="seat-portrait-wrap"
                  style={{
                    borderColor: p.color,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 24,
                    background: 'rgba(15, 23, 42, 0.85)',
                  }}
                >
                  {p.isHuman ? '🌟' : comp?.avatarEmoji ?? '✨'}
                </div>
              )}

              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                    <span>{p.isHuman ? '🌟' : comp?.avatarEmoji ?? '✨'}</span>
                    <strong style={{ fontSize: 14, color: p.color }}>
                      {p.name}
                    </strong>
                    {p.isHuman && <span className="badge">你</span>}
                  </div>
                  {isBusy ? (
                    <span className="badge badge-gold">思考中…</span>
                  ) : isTurn ? (
                    <span className="badge badge-gold">行动回合</span>
                  ) : null}
                </div>

                <div
                  style={{
                    marginTop: 5,
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 7,
                    fontSize: 12.5,
                    color: '#e2e8f0',
                  }}
                >
                  {config.mode === 'star_rush' && (
                    <span>
                      ⭐ <strong>{p.stars}</strong>/{config.targetStars}
                    </span>
                  )}
                  <span>
                    💰 <strong>{p.coins}</strong>
                  </span>
                  <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
                    净值 {p.netWorth}
                  </span>
                  <span>🃏 {p.handCount}张</span>
                </div>

                <div
                  style={{
                    marginTop: 5,
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 4,
                  }}
                >
                  {!p.isHuman && comp && (spriteUrl || comp.expressions) && (
                    <span
                      className="badge"
                      style={{ fontSize: 10, padding: '1px 5px', color: '#cbd5e1' }}
                    >
                      {expressionLabel(currentExpr)}
                      {currentAction !== 'idle'
                        ? ` · ${actionLabel(currentAction)}`
                        : ''}
                    </span>
                  )}
                  {partnerNames.length > 0 && (
                    <span className="badge badge-rose">
                      {partnerNames.length >= 2
                        ? `💞 三人行: ${partnerNames.join('、')}`
                        : `💞 伴侣: ${partnerNames[0]}`}
                    </span>
                  )}
                  {p.topGrudgeName && (p.topGrudgeValue ?? 0) >= 20 && (
                    <span
                      className="badge"
                      style={{
                        borderColor: 'rgba(251, 113, 133, 0.45)',
                        color: '#fecdd3',
                        fontSize: 10.5,
                      }}
                    >
                      💢 记仇: {p.topGrudgeName}
                    </span>
                  )}
                  {p.modifiers.map((m) => (
                    <span key={m.id} className="badge" style={{ fontSize: 10.5 }}>
                      {m.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {bubble && (
              <div className="speech-bubble" style={{ borderColor: p.color }}>
                <span style={{ marginRight: 4 }}>
                  {MOOD_EMOJI[bubble.mood] ?? '💬'}
                </span>
                {bubble.text}
              </div>
            )}
          </div>
        );
      })}

      {/* Built-in Interactive Portrait & Expression Preview Modal */}
      {inspectComp && (
        <div
          className="modal-backdrop"
          onClick={() => setInspectComp(null)}
        >
          <div
            className="modal-box"
            style={{ maxWidth: 640 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="row"
              style={{ justifyContent: 'space-between', marginBottom: 12 }}
            >
              <div className="row" style={{ gap: 8 }}>
                <span style={{ fontSize: 22 }}>{inspectComp.avatarEmoji}</span>
                <strong style={{ fontSize: 18, color: inspectComp.color }}>
                  {inspectComp.name} · 立绘与表情互动台
                </strong>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {inspectComp.portraitUrl && (
                  <button
                    type="button"
                    className={`btn btn-sm ${showFullBody ? 'btn-primary' : ''}`}
                    onClick={() => setShowFullBody((v) => !v)}
                  >
                    {showFullBody ? '切换表情差分' : '查看全身立绘'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setInspectComp(null)}
                >
                  关闭
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '230px minmax(0, 1fr)',
                gap: 16,
                alignItems: 'start',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  borderRadius: 14,
                  overflow: 'hidden',
                  border: `1.5px solid ${inspectComp.color}`,
                  background: 'rgba(15, 23, 42, 0.85)',
                  minHeight: 280,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <img
                  key={`${previewExpr}_${previewAction}`}
                  src={resolveCompanionImage(
                    inspectComp,
                    previewExpr,
                    showFullBody,
                  )}
                  alt={inspectComp.name}
                  className={`char-anim-${previewAction}`}
                  style={{
                    width: '100%',
                    maxHeight: 360,
                    objectFit: showFullBody ? 'contain' : 'cover',
                    display: 'block',
                  }}
                />
                <span className="fx-badge" style={{ top: 8, right: 8 }}>
                  {actionFxEmoji(previewAction)}
                </span>
              </div>

              <div className="col" style={{ gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                    切换表情差分（8 种）
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {EXPRESSION_META.map((e) => (
                      <button
                        type="button"
                        key={e.key}
                        className={`btn btn-sm ${
                          !showFullBody && previewExpr === e.key ? 'btn-primary' : ''
                        }`}
                        onClick={() => {
                          setShowFullBody(false);
                          setPreviewExpr(e.key);
                        }}
                      >
                        {e.emoji} {e.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                    播放互动动作（8 种）
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {ACTION_META.map((a) => (
                      <button
                        type="button"
                        key={a.key}
                        className={`btn btn-sm ${
                          previewAction === a.key ? 'btn-primary' : ''
                        }`}
                        onClick={() => setPreviewAction(a.key)}
                      >
                        <Sparkles size={11} />
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className="card"
                  style={{
                    padding: 10,
                    fontSize: 12,
                    color: '#cbd5e1',
                    lineHeight: 1.5,
                    maxHeight: 140,
                    overflowY: 'auto',
                  }}
                >
                  {inspectComp.persona}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
