import { ArrowLeft, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  BanterMode,
  BoardGraph,
  CompanionRuntimeConfig,
  DiceMode,
  GameMode,
  ProviderPublicView,
  RoomSnapshotResponse,
} from '../../shared/types';
import { api, type CatalogResponse } from '../api';

interface SetupWizardProps {
  catalog: CatalogResponse;
  providers: ProviderPublicView[];
  onBack: () => void;
  onCreated: (room: RoomSnapshotResponse) => void;
}

export function SetupWizard({
  catalog,
  providers,
  onBack,
  onCreated,
}: SetupWizardProps) {
  const defaultPreset =
    catalog.presets.find((p) => p.id === 'standard_15_20m') ?? catalog.presets[0];

  const [title, setTitle] = useState('识月球星夜桌游局');
  const [humanName, setHumanName] = useState('你');
  const [presetId, setPresetId] = useState(defaultPreset?.id ?? 'standard_15_20m');
  const [mode, setMode] = useState<GameMode>(
    (defaultPreset?.config.mode as GameMode) ?? 'star_rush',
  );
  const [mapTemplateId, setMapTemplateId] = useState(
    defaultPreset?.config.mapTemplateId ?? 'star_moon_ring',
  );
  const [nodeCount, setNodeCount] = useState(
    defaultPreset?.config.nodeCount ?? 24,
  );
  const [maxRounds, setMaxRounds] = useState(
    defaultPreset?.config.maxRounds ?? 12,
  );
  const [targetStars, setTargetStars] = useState(
    defaultPreset?.config.targetStars ?? 3,
  );
  const [targetNetWorth, setTargetNetWorth] = useState(
    defaultPreset?.config.targetNetWorth ?? 1150,
  );
  const [diceMode, setDiceMode] = useState<DiceMode>(
    (defaultPreset?.config.diceMode as DiceMode) ?? '1d8',
  );
  const [enableMarriage, setEnableMarriage] = useState(true);
  const [banterMode, setBanterMode] = useState<BanterMode>('active');

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    catalog.companionPresets.slice(0, 3).map((c) => c.id),
  );
  const [rosterOverrides, setRosterOverrides] = useState<
    Record<string, { providerId: string; model: string }>
  >({});
  const [customCompanions, setCustomCompanions] = useState<CompanionRuntimeConfig[]>(
    [],
  );

  const [previewBoard, setPreviewBoard] = useState<BoardGraph | null>(null);
  const [busy, setBusy] = useState(false);

  const activeMap = useMemo(
    () =>
      catalog.mapTemplates.find((m) => m.id === mapTemplateId) ??
      catalog.mapTemplates[0],
    [catalog.mapTemplates, mapTemplateId],
  );

  // Sync node count within bounds when map switches
  useEffect(() => {
    if (!activeMap) return;
    if (nodeCount < activeMap.minNodes || nodeCount > activeMap.maxNodes) {
      setNodeCount(activeMap.defaultNodes);
    }
  }, [activeMap, nodeCount]);

  // Fetch live SVG preview whenever map or nodeCount changes
  useEffect(() => {
    let cancelled = false;
    api
      .previewBoard(mapTemplateId, nodeCount)
      .then((res) => {
        if (!cancelled) setPreviewBoard(res.board);
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      cancelled = true;
    };
  }, [mapTemplateId, nodeCount]);

  const applyPreset = (id: string) => {
    setPresetId(id);
    const p = catalog.presets.find((x) => x.id === id);
    if (!p) return;
    if (p.config.nodeCount) setNodeCount(p.config.nodeCount);
    if (p.config.maxRounds) setMaxRounds(p.config.maxRounds);
    if (p.config.targetStars) setTargetStars(p.config.targetStars);
    if (p.config.targetNetWorth) setTargetNetWorth(p.config.targetNetWorth);
    if (p.config.diceMode) setDiceMode(p.config.diceMode);
  };

  const toggleCompanion = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const addCustomCompanion = () => {
    const defaultProv = providers[0];
    setCustomCompanions((prev) => [
      ...prev,
      {
        id: `custom_${Date.now().toString().slice(-4)}`,
        name: `星友 ${prev.length + 1}`,
        avatarEmoji: '🌠',
        color: '#fb923c',
        persona: '热情直率、爱凑热闹的星月牌友，喜欢开玩笑和吃瓜。',
        providerId: defaultProv?.id ?? 'mock',
        model: defaultProv?.defaultModel ?? 'mock-tabletop-v1',
      },
    ]);
  };

  const activeCompanions: CompanionRuntimeConfig[] = [
    ...catalog.companionPresets
      .filter((p) => selectedIds.includes(p.id))
      .map((p) => {
        const ov = rosterOverrides[p.id];
        const prov =
          providers.find((x) => x.id === ov?.providerId) ??
          providers.find((x) => x.id === 'mock') ??
          providers[0];
        return {
          id: p.id,
          name: p.name,
          avatarEmoji: p.avatarEmoji,
          color: p.color,
          persona: p.persona,
          providerId: ov?.providerId ?? prov?.id ?? 'mock',
          model: ov?.model ?? prov?.defaultModel ?? 'mock-tabletop-v1',
          avatarUrl: p.avatarUrl,
          portraitUrl: p.portraitUrl,
          expressions: p.expressions,
        };
      }),
    ...customCompanions,
  ];

  const totalPlayers = 1 + activeCompanions.length;
  const estLow = Math.round(
    ((maxRounds * (25 + activeCompanions.length * 14)) / 60) * 1.05,
  );
  const estHigh = Math.round(
    ((maxRounds * (25 + activeCompanions.length * 14)) / 60) * 1.32,
  );

  const handleStart = async () => {
    if (activeCompanions.length < 1 || activeCompanions.length > 5) {
      alert('请至少选择 1 位、最多 5 位 AI 伴侣同桌！');
      return;
    }
    setBusy(true);
    try {
      const res = await api.createGame({
        title: title.trim() || '星月转盘局',
        humanName: humanName.trim() || '你',
        presetId,
        configOverrides: {
          mode,
          mapTemplateId,
          nodeCount,
          maxRounds,
          targetStars,
          targetNetWorth,
          diceMode,
          enableMarriage,
          banterMode,
          pauseOnHumanChat: false,
        },
        companions: activeCompanions,
      });
      onCreated(res.room);
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="btn btn-sm" onClick={onBack}>
            <ArrowLeft size={14} />
            返回大厅
          </button>
          <h2 style={{ margin: 0 }}>开局调音台 · 配置你的星月派对</h2>
        </div>
        <div className="badge badge-gold">
          预估耗时：{estLow} ~ {estHigh} 分钟（{totalPlayers} 人桌）
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(340px, 1.25fr) minmax(300px, 1fr)',
          gap: 16,
        }}
      >
        {/* Left: Mode, Map, Duration Tuner */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 10 }}>
              <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                对局名称
                <input
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                你的席位昵称
                <input
                  className="input"
                  value={humanName}
                  onChange={(e) => setHumanName(e.target.value)}
                />
              </label>
            </div>

            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                游戏模式
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setMode('star_rush')}
                  style={{
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: 12,
                    borderColor:
                      mode === 'star_rush' ? 'var(--moon-gold)' : 'var(--border)',
                    background:
                      mode === 'star_rush'
                        ? 'rgba(246, 196, 83, 0.14)'
                        : undefined,
                  }}
                >
                  <span>⭐ 模式 A：摘星竞速</span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 400 }}>
                    攒月币追流动摘星台换星辉，道具互坑反转多
                  </span>
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setMode('star_tycoon')}
                  style={{
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: 12,
                    borderColor:
                      mode === 'star_tycoon' ? 'var(--moon-gold)' : 'var(--border)',
                    background:
                      mode === 'star_tycoon'
                        ? 'rgba(246, 196, 83, 0.14)'
                        : undefined,
                  }}
                >
                  <span>🏰 模式 B：星城大亨</span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 400 }}>
                    快棋买地建 Lv3 星塔收租，满轮按总净资产排名
                  </span>
                </button>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                时长节奏预设
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {catalog.presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => applyPreset(p.id)}
                    style={{
                      flexDirection: 'column',
                      padding: 10,
                      borderColor:
                        presetId === p.id ? 'var(--star-cyan)' : 'var(--border)',
                      background:
                        presetId === p.id
                          ? 'rgba(56, 189, 248, 0.15)'
                          : undefined,
                    }}
                  >
                    <span>{p.name}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
                      {p.estimatedMinutes[0]}–{p.estimatedMinutes[1]} 分钟
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                最大轮次 ({maxRounds})
                <input
                  className="input"
                  type="number"
                  min={6}
                  max={24}
                  value={maxRounds}
                  onChange={(e) => setMaxRounds(Number(e.target.value) || 12)}
                />
              </label>
              {mode === 'star_rush' ? (
                <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  摘星目标 ({targetStars}⭐)
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={6}
                    value={targetStars}
                    onChange={(e) => setTargetStars(Number(e.target.value) || 3)}
                  />
                </label>
              ) : (
                <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  目标净资产 ({targetNetWorth})
                  <input
                    className="input"
                    type="number"
                    min={600}
                    max={5000}
                    step={50}
                    value={targetNetWorth}
                    onChange={(e) =>
                      setTargetNetWorth(Number(e.target.value) || 1150)
                    }
                  />
                </label>
              )}
              <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                骰子模式
                <select
                  className="select"
                  value={diceMode}
                  onChange={(e) => setDiceMode(e.target.value as DiceMode)}
                >
                  <option value="1d8">1d8 (推荐标准)</option>
                  <option value="1d6">1d6 (精打细算)</option>
                  <option value="2d6">2d6 (疾驰狂奔)</option>
                </select>
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={enableMarriage}
                  onChange={(e) => setEnableMarriage(e.target.checked)}
                />
                <span>💍 启用「星月婚约」（结婚礼金 / 免租 / 离婚分家）</span>
              </label>
              <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                AI 话痨与插嘴频率
                <select
                  className="select"
                  value={banterMode}
                  onChange={(e) => setBanterMode(e.target.value as BanterMode)}
                >
                  <option value="quiet">克制（仅高光事件）</option>
                  <option value="active">活跃（推荐，有梗必接）</option>
                  <option value="chaotic">修罗场话痨（高频插嘴）</option>
                </select>
              </label>
            </div>
          </div>

          {/* Map & Node Count Slider + Live Preview */}
          <div className="card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <strong style={{ fontSize: 14 }}>地图与格子数量调节</strong>
                <select
                  className="select"
                  style={{ width: 'auto' }}
                  value={mapTemplateId}
                  onChange={(e) => setMapTemplateId(e.target.value)}
                >
                  {catalog.mapTemplates.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <span className="badge badge-gold">当前 {nodeCount} 格</span>
            </div>

            {activeMap && (
              <div style={{ marginBottom: 10 }}>
                <input
                  type="range"
                  min={activeMap.minNodes}
                  max={activeMap.maxNodes}
                  step={activeMap.stepSize}
                  value={nodeCount}
                  onChange={(e) => setNodeCount(Number(e.target.value))}
                  style={{ width: '100%' }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                  <span>紧凑 {activeMap.minNodes} 格（更快）</span>
                  <span>
                    {activeMap.description}
                    {activeMap.id === 'twin_star_orbit'
                      ? '（提示：含近道岔路，建议目标星设为 4 颗或适当加长）'
                      : ''}
                  </span>
                  <span>豪华 {activeMap.maxNodes} 格（更丰富）</span>
                </div>
              </div>
            )}

            {previewBoard && (
              <div
                style={{
                  height: 200,
                  borderRadius: 10,
                  background: 'rgba(9, 13, 26, 0.85)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg viewBox="0 0 1000 1000" style={{ width: '100%', height: '100%' }}>
                  {previewBoard.nodeOrder.map((id) => {
                    const n = previewBoard.nodes[id];
                    return n.nextIds.map((nid) => {
                      const target = previewBoard.nodes[nid];
                      if (!target) return null;
                      return (
                        <line
                          key={`${id}_${nid}`}
                          x1={n.position.x}
                          y1={n.position.y}
                          x2={target.position.x}
                          y2={target.position.y}
                          stroke="rgba(148,163,184,0.38)"
                          strokeWidth="6"
                        />
                      );
                    });
                  })}
                  {previewBoard.nodeOrder.map((id) => {
                    const n = previewBoard.nodes[id];
                    const zoneColor = n.zone
                      ? previewBoard.zones[n.zone]?.color
                      : undefined;
                    const fill =
                      n.tileType === 'start'
                        ? '#f59e0b'
                        : n.tileType === 'matchmaker'
                          ? '#f472b6'
                          : n.tileType === 'portal'
                            ? '#a78bfa'
                            : zoneColor ?? '#38bdf8';
                    return (
                      <circle
                        key={id}
                        cx={n.position.x}
                        cy={n.position.y}
                        r={n.tileType === 'start' ? 22 : 15}
                        fill={fill}
                        stroke="#090d1a"
                        strokeWidth="4"
                      />
                    );
                  })}
                </svg>
              </div>
            )}
          </div>
        </div>

        {/* Right: AI Companion Roster */}
        <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 15 }}>选择同桌 AI 伴侣（已选 {activeCompanions.length}/5）</strong>
            <button
              type="button"
              className="btn btn-sm"
              onClick={addCustomCompanion}
            >
              <Plus size={13} />
              新增自定义
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            已自动加载「识月球角色档案」，默认绑定内置离线 Mock（免 Key 即玩），也可随时切为你配置好的真模型端点。
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', maxHeight: 460 }}>
            {catalog.companionPresets.map((c) => {
              const checked = selectedIds.includes(c.id);
              const ov = rosterOverrides[c.id];
              const currentProvId = ov?.providerId ?? 'mock';
              const currentProv =
                providers.find((p) => p.id === currentProvId) ?? providers[0];

              return (
                <div
                  key={c.id}
                  style={{
                    padding: 10,
                    borderRadius: 10,
                    background: checked
                      ? 'rgba(30, 41, 72, 0.88)'
                      : 'rgba(13, 19, 36, 0.55)',
                    border: `1px solid ${checked ? c.color : 'var(--border)'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCompanion(c.id)}
                      />
                      {c.avatarUrl ? (
                        <img
                          src={c.avatarUrl}
                          alt={c.name}
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: '50%',
                            objectFit: 'cover',
                            objectPosition: '50% 18%',
                            border: `1.5px solid ${c.color}`,
                          }}
                        />
                      ) : (
                        <span>{c.avatarEmoji}</span>
                      )}
                      <strong style={{ color: c.color }}>{c.name}</strong>
                    </div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {c.expressions ? '立绘/8表情' : ''}
                      {c.sourceFile ? ` · ${c.sourceFile}` : ''}
                    </span>
                  </label>
                  <div style={{ fontSize: 12, color: '#cbd5e1' }}>{c.tagline}</div>
                  {checked && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <select
                        className="select"
                        value={currentProvId}
                        onChange={(e) => {
                          const nextProv = providers.find(
                            (x) => x.id === e.target.value,
                          );
                          setRosterOverrides((prev) => ({
                            ...prev,
                            [c.id]: {
                              providerId: e.target.value,
                              model: nextProv?.defaultModel ?? 'mock-tabletop-v1',
                            },
                          }));
                        }}
                      >
                        {providers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <input
                        className="input"
                        value={ov?.model ?? currentProv?.defaultModel ?? ''}
                        onChange={(e) =>
                          setRosterOverrides((prev) => ({
                            ...prev,
                            [c.id]: {
                              providerId: currentProvId,
                              model: e.target.value,
                            },
                          }))
                        }
                        placeholder="模型名"
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {customCompanions.map((c, idx) => (
              <div
                key={c.id}
                style={{
                  padding: 10,
                  borderRadius: 10,
                  background: 'rgba(30, 41, 72, 0.88)',
                  border: `1px solid ${c.color}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    className="input"
                    value={c.name}
                    onChange={(e) =>
                      setCustomCompanions((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, name: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() =>
                      setCustomCompanions((prev) =>
                        prev.filter((_, i) => i !== idx),
                      )
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <textarea
                  className="textarea"
                  rows={2}
                  value={c.persona}
                  onChange={(e) =>
                    setCustomCompanions((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, persona: e.target.value } : x,
                      ),
                    )
                  }
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={handleStart}
            style={{ marginTop: 'auto', padding: '12px 16px', fontSize: 15 }}
          >
            <Sparkles size={17} />
            {busy ? '正在搭建星月转盘…' : '开桌！开始星月派对'}
          </button>
        </div>
      </div>
    </div>
  );
}
