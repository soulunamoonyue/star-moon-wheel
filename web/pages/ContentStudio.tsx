import {
  ArrowLeft,
  CheckCircle2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import type {
  CompanionAction,
  CompanionExpression,
  CompanionPreset,
  EventDef,
  ItemDef,
} from '../../shared/types';
import { api, type CatalogResponse } from '../api';
import {
  ACTION_META,
  EXPRESSION_META,
  actionFxEmoji,
  resolveCompanionImage,
} from '../components/companionVisuals';

interface ContentStudioProps {
  catalog: CatalogResponse;
  onCatalogChanged: () => Promise<void>;
  onBack: () => void;
}

const SAMPLE_ITEM: ItemDef = {
  id: 'custom_moon_milk_tea',
  name: '星月珍珠奶茶',
  description: '喝一口满血续航，掷骰额外加骰并小赚一笔星币。',
  category: 'economy',
  timing: 'before_roll',
  shopCost: 14,
  targetSelector: 'self',
  effects: [
    { type: 'dice_bonus', diceCountDelta: 1 },
    { type: 'delta_coins', target: 'actor', amount: 8, scaleWithMoonTide: false },
  ],
  dramaScore: 55,
  banterHints: ['端起星月珍珠奶茶吸了一大口，气势暴涨'],
};

const SAMPLE_EVENT: EventDef = {
  id: 'evt_custom_meteor_shower',
  title: '流星奶茶快闪摊',
  description: '神秘小推车突然出现在广场中央，全场瞬间闻到焦糖香气。',
  scope: 'personal',
  weight: 10,
  effects: [{ type: 'delta_coins', target: 'actor', amount: 18, scaleWithMoonTide: true }],
  dramaScore: 65,
  banterHints: ['对流星奶茶摊表示真香或吐槽热量太高'],
  setsWorldTag: {
    tag: 'meteor_tea_boom',
    label: '流行·星月奶茶热潮',
    durationRounds: 3,
  },
  chainHint: '下几位路过事件格的人更容易撞见甜度暴击或排队花钱！',
};

export function ContentStudio({
  catalog,
  onCatalogChanged,
  onBack,
}: ContentStudioProps) {
  const [kind, setKind] = useState<'item' | 'event' | 'companion'>('item');
  const [jsonText, setJsonText] = useState(() =>
    JSON.stringify(SAMPLE_ITEM, null, 2),
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [selectedCompId, setSelectedCompId] = useState<string>(
    () => catalog.companionPresets[0]?.id ?? 'deepseek',
  );
  const [draftComp, setDraftComp] = useState<CompanionPreset>(() => ({
    ...(catalog.companionPresets[0] ?? {
      id: 'custom_companion',
      name: '新伴侣',
      avatarEmoji: '✨',
      color: '#38bdf8',
      tagline: '自定义星月伙伴',
      persona: '温柔体贴又带点调皮的识月球伙伴。',
    }),
  }));
  const [previewExpr, setPreviewExpr] = useState<CompanionExpression>('smile');
  const [previewAction, setPreviewAction] = useState<CompanionAction>('bounce');
  const [previewFull, setPreviewFull] = useState(false);

  const customItemSet = new Set(catalog.customItemIds ?? []);
  const customEventSet = new Set(catalog.customEventIds ?? []);

  const switchKind = (next: 'item' | 'event' | 'companion') => {
    setKind(next);
    setStatusMsg(null);
    setErrorMsg(null);
    if (next === 'item' || next === 'event') {
      setJsonText(
        JSON.stringify(next === 'item' ? SAMPLE_ITEM : SAMPLE_EVENT, null, 2),
      );
    }
  };

  const selectCompanion = (c: CompanionPreset) => {
    setSelectedCompId(c.id);
    setDraftComp({
      ...c,
      expressions: { ...(c.expressions ?? {}) },
    });
    setPreviewExpr('smile');
    setPreviewFull(false);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const startNewCompanion = () => {
    const id = `custom_${Date.now().toString().slice(-4)}`;
    const fresh: CompanionPreset = {
      id,
      name: '新伴侣',
      avatarEmoji: '🌠',
      color: '#fb7185',
      tagline: '来自星月之间的新伙伴',
      persona: '性格鲜明、喜欢在桌边插嘴逗乐的识月球伙伴。',
      expressions: {},
      isCustom: true,
    };
    setSelectedCompId(id);
    setDraftComp(fresh);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const uploadImageFile = async (
    file: File,
    onUrl: (url: string) => void,
  ): Promise<void> => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      const res = await api.uploadCompanionAsset(file.name, dataUrl);
      onUrl(res.url);
      setStatusMsg(`✅ 图片已上传保存：${res.url}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCompanion = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const cleanExpr: Partial<Record<CompanionExpression, string>> = {};
      for (const [k, v] of Object.entries(draftComp.expressions ?? {})) {
        if (v && v.trim()) {
          cleanExpr[k as CompanionExpression] = v.trim();
        }
      }
      const res = await api.saveCompanionProfile({
        id: draftComp.id.trim(),
        name: draftComp.name.trim(),
        avatarEmoji: draftComp.avatarEmoji.trim() || '✨',
        color: draftComp.color || '#38bdf8',
        tagline: draftComp.tagline.trim() || '星月伴侣角色',
        persona: draftComp.persona.trim() || '星月牌桌伴侣。',
        avatarUrl: draftComp.avatarUrl?.trim() || undefined,
        portraitUrl: draftComp.portraitUrl?.trim() || undefined,
        expressions: cleanExpr,
      });
      setDraftComp({
        ...res.companion,
        expressions: { ...(res.companion.expressions ?? {}) },
      });
      await onCatalogChanged();
      setStatusMsg(`✅ 「${res.companion.name}」的立绘与形象已保存到 content/custom/companions.json！`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCompanion = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.deleteCompanionProfile(id);
      await onCatalogChanged();
      setStatusMsg(`♻️ 已恢复默认或移除自定义伴侣 ${id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadEntry = (entry: ItemDef | EventDef) => {
    setStatusMsg(null);
    setErrorMsg(null);
    setJsonText(JSON.stringify(entry, null, 2));
  };

  const parseEditorJson = (): unknown | null => {
    try {
      return JSON.parse(jsonText);
    } catch (err) {
      setErrorMsg(
        `JSON 语法错误：${err instanceof Error ? err.message : String(err)}`,
      );
      setStatusMsg(null);
      return null;
    }
  };

  const handleValidate = async () => {
    if (kind !== 'item' && kind !== 'event') return;
    const parsed = parseEditorJson();
    if (!parsed) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.validateContent(kind, parsed);
      if (res.ok) {
        setStatusMsg('✅ Schema 校验通过，结构完全合法！');
      } else {
        setErrorMsg((res.errors ?? ['校验失败']).join('\n'));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    const parsed = parseEditorJson();
    if (!parsed) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (kind === 'item') {
        const res = await api.saveCustomItem(parsed);
        setStatusMsg(
          `✅ 自定义道具「${res.item.name}」已写入 content/custom/custom-items.json 并热加载！`,
        );
      } else {
        const res = await api.saveCustomEvent(parsed);
        setStatusMsg(
          `✅ 自定义事件「${res.event.title}」已写入 content/custom/custom-events.json 并热加载！`,
        );
      }
      await onCatalogChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCustom = async (targetKind: 'item' | 'event', id: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.deleteCustomEntry(targetKind, id);
      setStatusMsg(`🗑️ 已删除自定义条目 ${id} 并重新加载目录`);
      await onCatalogChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReload = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const summary = await api.reloadContent();
      await onCatalogChanged();
      setStatusMsg(
        `🔄 热重载完成：道具 ${summary.itemsCount} 个 · 事件 ${summary.eventsCount} 个 · 地图 ${summary.mapsCount} 张`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const list = kind === 'item' ? catalog.items : catalog.events;

  return (
    <div className="page-shell">
      <div
        className="row"
        style={{ justifyContent: 'space-between', marginBottom: 18, flexWrap: 'wrap' }}
      >
        <div className="row" style={{ gap: 10 }}>
          <button type="button" className="btn" onClick={onBack}>
            <ArrowLeft size={15} />
            返回大厅
          </button>
          <h1 style={{ margin: 0, fontSize: 22, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Wrench size={20} color="var(--moon-gold)" />
            星月工坊 · 道具与事件扩展台
          </h1>
        </div>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void handleReload()}
        >
          <RefreshCw size={14} />
          热重载 content 目录
        </button>
      </div>

      <div className="row" style={{ gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn btn-sm ${kind === 'item' ? 'btn-primary' : ''}`}
          onClick={() => switchKind('item')}
        >
          🪄 道具工坊 ({catalog.items.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm ${kind === 'event' ? 'btn-primary' : ''}`}
          onClick={() => switchKind('event')}
        >
          ✨ 事件工坊 ({catalog.events.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm ${kind === 'companion' ? 'btn-primary' : ''}`}
          onClick={() => switchKind('companion')}
        >
          🎭 伴侣立绘与形象 ({catalog.companionPresets.length})
        </button>
      </div>

      {kind === 'companion' ? (
        <div className="studio-grid">
          <div className="card" style={{ padding: 12, maxHeight: '76vh', overflowY: 'auto' }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <strong style={{ fontSize: 14 }}>AI 伴侣花名册</strong>
              <button type="button" className="btn btn-sm" onClick={startNewCompanion}>
                <Plus size={12} />
                新建伴侣
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {catalog.companionPresets.map((c) => {
                const selected = selectedCompId === c.id;
                const thumb = c.avatarUrl || resolveCompanionImage(c, 'smile');
                return (
                  <div
                    key={c.id}
                    onClick={() => selectCompanion(c)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: selected
                        ? 'rgba(56, 189, 248, 0.16)'
                        : 'rgba(15, 23, 42, 0.72)',
                      border: `1px solid ${selected ? c.color : 'var(--border)'}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      cursor: 'pointer',
                    }}
                  >
                    <div className="row" style={{ gap: 8, minWidth: 0 }}>
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={c.name}
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: '50%',
                            objectFit: 'cover',
                            objectPosition: '50% 18%',
                            border: `1.5px solid ${c.color}`,
                          }}
                        />
                      ) : (
                        <span style={{ fontSize: 22 }}>{c.avatarEmoji}</span>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: c.color, fontSize: 13.5 }}>
                          {c.name}{' '}
                          {c.isCustom && (
                            <span className="badge badge-gold" style={{ fontSize: 10 }}>
                              已自定义
                            </span>
                          )}
                        </div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {c.id} · {Object.keys(c.expressions ?? {}).length} 表情
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '190px minmax(0, 1fr)',
                gap: 14,
                alignItems: 'start',
              }}
            >
              {/* Live Animated Preview Stage */}
              <div className="col" style={{ gap: 8 }}>
                <div
                  style={{
                    position: 'relative',
                    borderRadius: 12,
                    overflow: 'hidden',
                    border: `1.5px solid ${draftComp.color}`,
                    background: 'rgba(15, 23, 42, 0.85)',
                    height: 230,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {resolveCompanionImage(draftComp, previewExpr, previewFull) ? (
                    <img
                      key={`${previewExpr}_${previewAction}_${previewFull}`}
                      src={resolveCompanionImage(draftComp, previewExpr, previewFull)}
                      alt={draftComp.name}
                      className={`char-anim-${previewAction}`}
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: previewFull ? 'contain' : 'cover',
                        objectPosition: '50% 15%',
                      }}
                    />
                  ) : (
                    <span style={{ fontSize: 48 }}>{draftComp.avatarEmoji}</span>
                  )}
                  <span className="fx-badge">{actionFxEmoji(previewAction)}</span>
                </div>
                <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${!previewFull ? 'btn-primary' : ''}`}
                    onClick={() => setPreviewFull(false)}
                  >
                    表情预览
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${previewFull ? 'btn-primary' : ''}`}
                    onClick={() => setPreviewFull(true)}
                  >
                    全身立绘
                  </button>
                </div>
                <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                  {ACTION_META.map((a) => (
                    <button
                      type="button"
                      key={a.key}
                      className={`btn btn-sm ${previewAction === a.key ? 'btn-primary' : ''}`}
                      style={{ fontSize: 10.5, padding: '2px 6px' }}
                      onClick={() => setPreviewAction(a.key)}
                    >
                      <Sparkles size={10} />
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Profile & Upload Controls */}
              <div className="col" style={{ gap: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 80px 80px', gap: 8 }}>
                  <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    伴侣 ID
                    <input
                      className="input"
                      value={draftComp.id}
                      onChange={(e) =>
                        setDraftComp((p) => ({ ...p, id: e.target.value }))
                      }
                    />
                  </label>
                  <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    显示名称
                    <input
                      className="input"
                      value={draftComp.name}
                      onChange={(e) =>
                        setDraftComp((p) => ({ ...p, name: e.target.value }))
                      }
                    />
                  </label>
                  <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Emoji
                    <input
                      className="input"
                      value={draftComp.avatarEmoji}
                      onChange={(e) =>
                        setDraftComp((p) => ({ ...p, avatarEmoji: e.target.value }))
                      }
                    />
                  </label>
                  <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    主题色
                    <input
                      className="input"
                      type="color"
                      style={{ height: 34, padding: 2 }}
                      value={draftComp.color}
                      onChange={(e) =>
                        setDraftComp((p) => ({ ...p, color: e.target.value }))
                      }
                    />
                  </label>
                </div>

                <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  一句话设定标签
                  <input
                    className="input"
                    value={draftComp.tagline}
                    onChange={(e) =>
                      setDraftComp((p) => ({ ...p, tagline: e.target.value }))
                    }
                  />
                </label>

                <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  性格人设与说话风格 Prompt
                  <textarea
                    className="textarea"
                    rows={3}
                    value={draftComp.persona}
                    onChange={(e) =>
                      setDraftComp((p) => ({ ...p, persona: e.target.value }))
                    }
                  />
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div className="col" style={{ gap: 4 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      全身立绘 URL / 上传
                    </span>
                    <div className="row" style={{ gap: 4 }}>
                      <input
                        className="input"
                        value={draftComp.portraitUrl ?? ''}
                        onChange={(e) =>
                          setDraftComp((p) => ({
                            ...p,
                            portraitUrl: e.target.value,
                          }))
                        }
                        placeholder="/api/assets/..."
                      />
                      <label className="btn btn-sm" style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        <Upload size={12} />
                        上传
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              void uploadImageFile(f, (url) =>
                                setDraftComp((p) => ({ ...p, portraitUrl: url })),
                              );
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <div className="col" style={{ gap: 4 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      圆形头像 URL / 上传
                    </span>
                    <div className="row" style={{ gap: 4 }}>
                      <input
                        className="input"
                        value={draftComp.avatarUrl ?? ''}
                        onChange={(e) =>
                          setDraftComp((p) => ({
                            ...p,
                            avatarUrl: e.target.value,
                          }))
                        }
                        placeholder="/api/assets/..."
                      />
                      <label className="btn btn-sm" style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        <Upload size={12} />
                        上传
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              void uploadImageFile(f, (url) =>
                                setDraftComp((p) => ({ ...p, avatarUrl: url })),
                              );
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 8 Expression Slots Grid */}
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                8 种表情差分资源（AI 对话时将自主选择表情与动作！）
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))',
                  gap: 8,
                }}
              >
                {EXPRESSION_META.map((em) => {
                  const exprUrl = draftComp.expressions?.[em.key] ?? '';
                  return (
                    <div
                      key={em.key}
                      style={{
                        padding: 8,
                        borderRadius: 10,
                        background: 'rgba(15, 23, 42, 0.72)',
                        border: `1px solid ${
                          previewExpr === em.key
                            ? 'var(--star-cyan)'
                            : 'var(--border)'
                        }`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '2px 6px', fontSize: 11.5 }}
                          onClick={() => {
                            setPreviewFull(false);
                            setPreviewExpr(em.key);
                          }}
                        >
                          {em.emoji} {em.label}
                        </button>
                        <label className="btn btn-sm" style={{ cursor: 'pointer', padding: '2px 6px', fontSize: 11 }}>
                          <Upload size={11} />
                          换图
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                void uploadImageFile(f, (url) =>
                                  setDraftComp((p) => ({
                                    ...p,
                                    expressions: {
                                      ...(p.expressions ?? {}),
                                      [em.key]: url,
                                    },
                                  })),
                                );
                              }
                            }}
                          />
                        </label>
                      </div>
                      <input
                        className="input"
                        style={{ fontSize: 11, padding: '3px 6px' }}
                        value={exprUrl}
                        onChange={(e) =>
                          setDraftComp((p) => ({
                            ...p,
                            expressions: {
                              ...(p.expressions ?? {}),
                              [em.key]: e.target.value,
                            },
                          }))
                        }
                        placeholder="留空则回退默认立绘"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {statusMsg && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(34, 197, 94, 0.14)',
                  border: '1px solid rgba(34, 197, 94, 0.4)',
                  color: '#86efac',
                  fontSize: 12.5,
                }}
              >
                {statusMsg}
              </div>
            )}
            {errorMsg && (
              <pre
                style={{
                  margin: 0,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  color: '#fca5a5',
                  fontSize: 12,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {errorMsg}
              </pre>
            )}

            <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
              {draftComp.isCustom && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy}
                  onClick={() => void handleDeleteCompanion(draftComp.id)}
                >
                  <Trash2 size={14} />
                  恢复默认 / 删除
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void handleSaveCompanion()}
              >
                <Save size={14} />
                保存伴侣形象配置
              </button>
            </div>
          </div>
        </div>
      ) : (
      <div className="studio-grid">
        <div className="card" style={{ padding: 12, maxHeight: '72vh', overflowY: 'auto' }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>
            {kind === 'item' ? '当前全部道具' : '当前全部事件'}（点击载入编辑参考）
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {list.map((entry) => {
              const isCustom =
                kind === 'item'
                  ? customItemSet.has(entry.id)
                  : customEventSet.has(entry.id);
              const label =
                kind === 'item' ? (entry as ItemDef).name : (entry as EventDef).title;
              return (
                <div
                  key={entry.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'rgba(15, 23, 42, 0.72)',
                    border: `1px solid ${isCustom ? 'var(--moon-gold)' : 'var(--border)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                  onClick={() => handleLoadEntry(entry)}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>
                      {isCustom ? '✨ ' : ''}
                      {label}
                    </div>
                    <div className="muted" style={{ fontSize: 11 }}>
                      {entry.id}
                    </div>
                  </div>
                  {isCustom && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteCustom(kind, entry.id);
                      }}
                      title="删除自定义条目"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              <strong>
                编辑自定义 {kind === 'item' ? 'ItemDef' : 'EventDef'} JSON
              </strong>
              <div className="muted" style={{ fontSize: 12 }}>
                保存到 <code>content/custom/</code> 后立即可在新对局或已有棋盘抽卡池生效（内置 ID 不可覆盖，请使用新 ID）。
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => switchKind(kind)}
            >
              填入空白模板
            </button>
          </div>

          <textarea
            className="json-editor"
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            spellCheck={false}
          />

          {statusMsg && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: 'rgba(34, 197, 94, 0.14)',
                border: '1px solid rgba(34, 197, 94, 0.4)',
                color: '#86efac',
                fontSize: 12.5,
              }}
            >
              {statusMsg}
            </div>
          )}

          {errorMsg && (
            <pre
              style={{
                margin: 0,
                padding: '8px 10px',
                borderRadius: 8,
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
                color: '#fca5a5',
                fontSize: 12,
                whiteSpace: 'pre-wrap',
              }}
            >
              {errorMsg}
            </pre>
          )}

          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void handleValidate()}
            >
              <CheckCircle2 size={14} />
              校验 Schema
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void handleSave()}
            >
              <Save size={14} />
              保存并热更新
            </button>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
