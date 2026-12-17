import { ArrowLeft, CheckCircle2, Pencil, Plus, Save, Trash2, X, Zap } from 'lucide-react';
import { useState } from 'react';
import type { ProviderKind, ProviderPublicView, ReasoningEffort } from '../../shared/types';
import { api } from '../api';

interface ProviderSettingsProps {
  providers: ProviderPublicView[];
  onRefresh: () => Promise<void>;
  onBack: () => void;
}

const KIND_DEFAULTS: Record<ProviderKind, { baseUrl: string; model: string }> = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  bailian: {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  openai_compat: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  openai_responses: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  gemini: { baseUrl: '', model: 'gemini-2.5-flash' },
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:14b' },
  mock: { baseUrl: '', model: 'mock-tabletop-v1' },
};

export function ProviderSettings({
  providers,
  onRefresh,
  onBack,
}: ProviderSettingsProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingKeyLast4, setEditingKeyLast4] = useState<string>('');
  const [name, setName] = useState('DeepSeek 桌游端点');
  const [kind, setKind] = useState<ProviderKind>('deepseek');
  const [baseUrl, setBaseUrl] = useState(KIND_DEFAULTS.deepseek.baseUrl);
  const [apiKey, setApiKey] = useState('');
  const [defaultModel, setDefaultModel] = useState(KIND_DEFAULTS.deepseek.model);
  const [proxyUrl, setProxyUrl] = useState('');
  const [reasoningEffort, setReasoningEffort] =
    useState<ReasoningEffort>('default');
  const [busy, setBusy] = useState(false);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; msg: string }>
  >({});

  const resetForm = () => {
    setEditingId(null);
    setEditingKeyLast4('');
    setName('DeepSeek 桌游端点');
    setKind('deepseek');
    setBaseUrl(KIND_DEFAULTS.deepseek.baseUrl);
    setDefaultModel(KIND_DEFAULTS.deepseek.model);
    setApiKey('');
    setProxyUrl('');
    setReasoningEffort('default');
  };

  const startEditing = (p: ProviderPublicView) => {
    setEditingId(p.id);
    setEditingKeyLast4(p.hasKey ? p.keyLast4 : '');
    setName(p.name);
    setKind(p.kind);
    setBaseUrl(p.baseUrl);
    setDefaultModel(p.defaultModel);
    setProxyUrl(p.proxyUrl);
    setReasoningEffort(p.reasoningEffort);
    setApiKey('');
  };

  const handleKindChange = (nextKind: ProviderKind) => {
    const prevDefaults = KIND_DEFAULTS[kind];
    setKind(nextKind);
    if (!editingId || !baseUrl || baseUrl === prevDefaults.baseUrl) {
      setBaseUrl(KIND_DEFAULTS[nextKind].baseUrl);
    }
    if (!editingId || !defaultModel || defaultModel === prevDefaults.model) {
      setDefaultModel(KIND_DEFAULTS[nextKind].model);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name,
        kind,
        baseUrl,
        apiKey,
        defaultModel,
        proxyUrl,
        reasoningEffort,
      };
      if (editingId) {
        await api.updateProvider(editingId, { ...payload, id: editingId });
        resetForm();
      } else {
        await api.saveProvider(payload);
        setApiKey('');
      }
      await onRefresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (id: string) => {
    setTestResults((prev) => ({ ...prev, [id]: { ok: true, msg: '测试中…' } }));
    try {
      const res = await api.testProvider(id);
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          ok: res.ok,
          msg: res.ok
            ? `连通成功 (${res.latencyMs}ms): ${res.sample}`
            : `失败: ${res.error}`,
        },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          ok: false,
          msg: err instanceof Error ? err.message : String(err),
        },
      }));
    }
  };

  const handleDelete = async (id: string) => {
    if (id === 'mock') return;
    if (editingId === id) resetForm();
    await api.deleteProvider(id);
    await onRefresh();
  };

  return (
    <div className="page-shell">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
        <button className="btn btn-sm" onClick={onBack}>
          <ArrowLeft size={14} />
          返回大厅
        </button>
        <h2 style={{ margin: 0 }}>模型与 API 连接池管理</h2>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(320px, 1.1fr) minmax(300px, 1fr)',
          gap: 18,
        }}
      >
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>已配置端点 ({providers.length})</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {providers.map((p) => {
              const test = testResults[p.id];
              return (
                <div
                  key={p.id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'rgba(10, 15, 30, 0.72)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong>{p.name}</strong>{' '}
                      <span className="badge">{p.kind}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleTest(p.id)}
                      >
                        <Zap size={12} />
                        测试
                      </button>
                      {p.id !== 'mock' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => startEditing(p)}
                          style={{
                            borderColor:
                              editingId === p.id ? 'var(--moon-gold)' : undefined,
                          }}
                        >
                          <Pencil size={12} />
                          编辑
                        </button>
                      )}
                      {p.id !== 'mock' && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => handleDelete(p.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    默认模型：<code>{p.defaultModel}</code> · Key：
                    {p.hasKey ? `已存 (…${p.keyLast4})` : p.kind === 'mock' ? '免 Key' : '未填写'}
                  </div>
                  {test && (
                    <div
                      style={{
                        fontSize: 12,
                        color: test.ok ? 'var(--emerald)' : 'var(--danger)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <CheckCircle2 size={12} />
                      {test.msg}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <form
          className="card"
          style={{
            padding: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            borderColor: editingId ? 'var(--moon-gold)' : undefined,
          }}
          onSubmit={handleSubmit}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>
              {editingId ? `编辑 API 端点 (${name})` : '添加新 API 端点'}
            </h3>
            {editingId && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={resetForm}
              >
                <X size={13} />
                取消编辑
              </button>
            )}
          </div>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            显示名称
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            协议类型
            <select
              className="select"
              value={kind}
              onChange={(e) => handleKindChange(e.target.value as ProviderKind)}
            >
              <option value="deepseek">DeepSeek (OpenAI 兼容)</option>
              <option value="bailian">阿里云百炼 DashScope</option>
              <option value="gemini">Google Gemini (Interactions API)</option>
              <option value="openai_compat">通用 OpenAI Chat 兼容</option>
              <option value="openai_responses">OpenAI Responses API</option>
              <option value="ollama">本地 Ollama</option>
              <option value="mock">离线 Mock</option>
            </select>
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Base URL（Gemini 可留空）
            <input
              className="input"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.deepseek.com/v1"
            />
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            API Key（仅存本地服务端 SQLite）
            <input
              className="input"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                editingId && editingKeyLast4
                  ? `留空保留原 Key (…${editingKeyLast4})，输入则覆盖`
                  : 'sk-...'
              }
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              默认模型
              <input
                className="input"
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                required
              />
            </label>
            <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              思考强度
              <select
                className="select"
                value={reasoningEffort}
                onChange={(e) =>
                  setReasoningEffort(e.target.value as ReasoningEffort)
                }
              >
                <option value="default">默认</option>
                <option value="none">关闭 / 极速</option>
                <option value="minimal">Minimal</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
              </select>
            </label>
          </div>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            HTTP 代理（可选）
            <input
              className="input"
              value={proxyUrl}
              onChange={(e) => setProxyUrl(e.target.value)}
              placeholder="http://127.0.0.1:7890"
            />
          </label>
          <button
            className="btn btn-primary"
            type="submit"
            disabled={busy}
            style={{ marginTop: 6 }}
          >
            {editingId ? <Save size={15} /> : <Plus size={15} />}
            {editingId ? '更新端点配置' : '保存端点'}
          </button>
        </form>
      </div>
    </div>
  );
}
