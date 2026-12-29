import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { automationApi } from '../../api/devices';
import type {
  AutomationConfig,
  AutomationDirection,
  AutomationMode,
  AutomationRule,
  AutomationRuleDraft,
  DeviceName,
} from '../../api/devices';
import { DEVICE_LABELS } from '../../hooks/useDeviceControl';
import { errorMessage } from '../../lib/errors';
import { METRICS, SENSOR_KEYS } from '../../lib/sensors';
import type { SensorKey } from '../../types';

const DEVICE_OPTIONS: Array<{ value: DeviceName; label: string }> = [
  { value: 'pump', label: DEVICE_LABELS.pump },
  { value: 'fan', label: DEVICE_LABELS.fan },
  { value: 'light', label: DEVICE_LABELS.light },
  { value: 'valve', label: DEVICE_LABELS.valve },
  { value: 'relay', label: DEVICE_LABELS.relay },
];

interface EditableRuleDraft {
  name: string;
  metric: SensorKey;
  device: DeviceName;
  direction: AutomationDirection;
  trigger_threshold: string;
  release_threshold: string;
  enabled: boolean;
  cooldown_seconds: string;
}

interface EditableRule extends EditableRuleDraft {
  id: number;
  rule_key?: string;
  last_triggered_at: string | null;
  last_action_state: AutomationRule['last_action_state'];
  updated_at: string | null;
  updated_by: string | null;
}

const DEFAULT_DRAFT: EditableRuleDraft = {
  name: '自定义联动规则',
  metric: 'air_humi',
  device: 'valve',
  direction: 'below',
  trigger_threshold: '40',
  release_threshold: '60',
  enabled: true,
  cooldown_seconds: '15',
};

function toEditableRule(rule: AutomationRule): EditableRule {
  return {
    ...rule,
    trigger_threshold: String(rule.trigger_threshold),
    release_threshold: String(rule.release_threshold),
    cooldown_seconds: String(rule.cooldown_seconds),
  };
}

function parseNumberText(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return Number.NaN;
  return Number(trimmed);
}

function parseCooldownText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 0 || num > 3600) return null;
  return num;
}

function formatRuleTime(value: string | null) {
  if (!value) return '尚未触发';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function validateRuleDraft(rule: EditableRuleDraft) {
  const unit = METRICS[rule.metric]?.unit ?? '';
  const name = rule.name.trim();
  if (!name) {
    return { valid: false, text: '请输入规则名称' };
  }
  if (name.length > 64) {
    return { valid: false, text: '规则名称不能超过 64 个字符' };
  }
  const trig = parseNumberText(rule.trigger_threshold);
  const rel = parseNumberText(rule.release_threshold);
  if (!Number.isFinite(trig) || !Number.isFinite(rel)) {
    return { valid: false, text: '请输入有效的开启与关闭阈值' };
  }
  const cooldown = parseCooldownText(rule.cooldown_seconds);
  if (cooldown === null) {
    return { valid: false, text: '防抖冷却时间必须为 0~3600 之间的整数秒' };
  }
  if (rule.direction === 'below') {
    if (trig >= rel) {
      return { valid: false, text: `低值触发要求开启阈值（${trig}）< 关闭阈值（${rel}）` };
    }
    return {
      valid: true,
      text: `< ${trig}${unit} 开启 · > ${rel}${unit} 关闭（回差防抖区间 ${trig}~${rel}${unit}）`,
    };
  }
  if (trig <= rel) {
    return { valid: false, text: `高值触发要求开启阈值（${trig}）> 关闭阈值（${rel}）` };
  }
  return {
    valid: true,
    text: `> ${trig}${unit} 开启 · < ${rel}${unit} 关闭（回差防抖区间 ${rel}~${trig}${unit}）`,
  };
}

interface AutomationRulesPanelProps {
  onSaved: (config: AutomationConfig) => void;
  onClose: () => void;
}

export function AutomationRulesPanel({ onSaved, onClose }: AutomationRulesPanelProps) {
  const [mode, setMode] = useState<AutomationMode>('manual');
  const [rules, setRules] = useState<EditableRule[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [draft, setDraft] = useState<EditableRuleDraft>(DEFAULT_DRAFT);
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const config = await automationApi.getConfig(controller.signal);
      if (!controller.signal.aborted) {
        setMode(config.mode);
        setRules(config.rules.map(toEditableRule));
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(errorMessage(reason));
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const updateRule = (id: number, patch: Partial<EditableRule>) => {
    setRules(previous => (previous ?? []).map(item => (item.id === id ? { ...item, ...patch } : item)));
  };

  async function handleModeSwitch(nextMode: AutomationMode) {
    if (saving || nextMode === mode) return;
    setSaving(true);
    setError('');
    try {
      const updated = await automationApi.setMode(nextMode);
      setMode(updated.mode);
      onSaved(updated);
      toast.success(nextMode === 'auto' ? '已切换为自动联动模式' : '已切换为手动控制模式');
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveRules() {
    if (!rules || !rules.length || saving) return;
    const payload: AutomationRule[] = [];
    for (const rule of rules) {
      const check = validateRuleDraft(rule);
      if (!check.valid) {
        setError(`规则「${rule.name.trim() || `规则 #${rule.id}`}」：${check.text}`);
        return;
      }
      payload.push({
        ...rule,
        name: rule.name.trim(),
        trigger_threshold: parseNumberText(rule.trigger_threshold),
        release_threshold: parseNumberText(rule.release_threshold),
        cooldown_seconds: parseCooldownText(rule.cooldown_seconds) ?? 15,
      });
    }
    setSaving(true);
    setError('');
    try {
      const updated = await automationApi.saveRules(payload);
      setMode(updated.mode);
      setRules(updated.rules.map(toEditableRule));
      onSaved(updated);
      toast.success('智能联动规则已保存');
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateRule() {
    const check = validateRuleDraft(draft);
    if (!check.valid) {
      setError(`新增规则：${check.text}`);
      return;
    }
    const createPayload: AutomationRuleDraft = {
      name: draft.name.trim(),
      metric: draft.metric,
      device: draft.device,
      direction: draft.direction,
      trigger_threshold: parseNumberText(draft.trigger_threshold),
      release_threshold: parseNumberText(draft.release_threshold),
      enabled: draft.enabled,
      cooldown_seconds: parseCooldownText(draft.cooldown_seconds) ?? 15,
    };
    setAdding(true);
    setError('');
    try {
      const response = await automationApi.createRule(createPayload);
      setRules(previous => [...(previous ?? []), toEditableRule(response.data)]);
      setMode(response.config.mode);
      onSaved(response.config);
      setDraft(DEFAULT_DRAFT);
      setShowAddForm(false);
      toast.success(`已添加规则「${response.data.name}」`);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setAdding(false);
    }
  }

  async function handleDeleteRule(rule: EditableRule) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await automationApi.deleteRule(rule.id);
      setRules(previous => (previous ?? []).filter(item => item.id !== rule.id));
      setMode(updated.mode);
      onSaved(updated);
      toast.success(`已删除规则「${rule.name || `规则 #${rule.id}`}」`);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  const draftHint = validateRuleDraft(draft);

  return (
    <div className="alert-dialog-body automation-dialog-body">
      <div className="automation-mode-bar">
        <div>
          <strong>控制模式</strong>
          <p className="muted">
            开启自动模式后，每次传感器上报将按下方阈值规则自动执行联动；开启与关闭阈值之间保留回差死区，防止继电器在临界点反复通断。
          </p>
        </div>
        <div className="mode-toggle" role="group" aria-label="弹窗内控制模式切换">
          <button
            type="button"
            className={mode === 'manual' ? 'is-active' : ''}
            aria-pressed={mode === 'manual'}
            disabled={saving}
            onClick={() => void handleModeSwitch('manual')}
          >
            手动模式
          </button>
          <button
            type="button"
            className={mode === 'auto' ? 'is-active' : ''}
            aria-pressed={mode === 'auto'}
            disabled={saving}
            onClick={() => void handleModeSwitch('auto')}
          >
            自动模式
          </button>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
          <button type="button" className="text-button" onClick={() => void load()}>重新加载</button>
        </div>
      )}

      {loading && !rules ? (
        <div className="empty-state">正在加载联动规则…</div>
      ) : (
        <>
          <div className="automation-toolbar">
            <span className="muted">共 {rules?.length ?? 0} 条联动规则（已启用 {(rules ?? []).filter(r => r.enabled).length} 条）</span>
            <button
              type="button"
              className="button small"
              disabled={saving || adding}
              onClick={() => setShowAddForm(prev => !prev)}
            >
              <Plus size={14} />
              {showAddForm ? '收起新增' : '新增规则'}
            </button>
          </div>

          {showAddForm && (
            <form
              onSubmit={event => {
                event.preventDefault();
                if (!adding && draftHint.valid) {
                  void handleCreateRule();
                }
              }}
            >
              <fieldset className="alert-rule automation-draft-card" disabled={adding}>
              <legend>新增自定义规则</legend>
              <div className="automation-fields-row">
                <label>
                  规则名称
                  <input
                    type="text"
                    maxLength={64}
                    value={draft.name}
                    aria-label="新增规则名称"
                    onChange={e => setDraft(prev => ({ ...prev, name: e.target.value }))}
                  />
                </label>
                <label>
                  监测指标
                  <select
                    aria-label="新增规则监测指标"
                    value={draft.metric}
                    onChange={e => setDraft(prev => ({ ...prev, metric: e.target.value as SensorKey }))}
                  >
                    {SENSOR_KEYS.map(key => (
                      <option key={key} value={key}>{METRICS[key].name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  目标设备
                  <select
                    aria-label="新增规则目标设备"
                    value={draft.device}
                    onChange={e => setDraft(prev => ({ ...prev, device: e.target.value as DeviceName }))}
                  >
                    {DEVICE_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  触发方向
                  <select
                    aria-label="新增规则触发方向"
                    value={draft.direction}
                    onChange={e => setDraft(prev => ({ ...prev, direction: e.target.value as AutomationDirection }))}
                  >
                    <option value="below">低值开启 / 高值关闭</option>
                    <option value="above">高值开启 / 低值关闭</option>
                  </select>
                </label>
              </div>
              <div className="automation-thresholds-row">
                <label>
                  开启阈值（{METRICS[draft.metric].unit || '数值'}）
                  <input
                    type="text"
                    inputMode="decimal"
                    value={draft.trigger_threshold}
                    aria-label="新增规则开启阈值"
                    onChange={e => setDraft(prev => ({ ...prev, trigger_threshold: e.target.value }))}
                  />
                </label>
                <label>
                  关闭阈值（{METRICS[draft.metric].unit || '数值'}）
                  <input
                    type="text"
                    inputMode="decimal"
                    value={draft.release_threshold}
                    aria-label="新增规则关闭阈值"
                    onChange={e => setDraft(prev => ({ ...prev, release_threshold: e.target.value }))}
                  />
                </label>
                <label>
                  防抖冷却（秒）
                  <input
                    type="text"
                    inputMode="numeric"
                    value={draft.cooldown_seconds}
                    aria-label="新增规则冷却秒数"
                    onChange={e => setDraft(prev => ({ ...prev, cooldown_seconds: e.target.value }))}
                  />
                </label>
              </div>
              <p className={draftHint.valid ? 'automation-hint' : 'error-text'}>{draftHint.text}</p>
              <div className="alert-dialog-actions">
                <button type="button" className="button small" onClick={() => setShowAddForm(false)}>取消</button>
                <button
                  type="submit"
                  className="button primary small"
                  disabled={adding || !draftHint.valid}
                >
                  {adding ? '正在添加…' : '确认添加'}
                </button>
              </div>
              </fieldset>
            </form>
          )}

          <form
            onSubmit={event => {
              event.preventDefault();
              void handleSaveRules();
            }}
          >

          {!rules?.length ? (
            <div className="empty-state">暂无联动规则，点击上方“新增规则”创建。</div>
          ) : (
            <div className="automation-rules-grid">
              {rules.map(rule => {
                const hint = validateRuleDraft(rule);
                const unit = METRICS[rule.metric]?.unit || '数值';
                const labelPrefix = rule.name || `规则 #${rule.id}`;
                return (
                  <fieldset className="alert-rule automation-rule-card" key={rule.id} disabled={saving}>
                    <legend>{labelPrefix}</legend>
                    <div className="automation-card-top">
                      <label className="alert-checkbox">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          aria-label={`启用${labelPrefix}`}
                          onChange={e => updateRule(rule.id, { enabled: e.target.checked })}
                        />
                        启用规则
                      </label>
                      <button
                        type="button"
                        className="icon-button"
                        title={`删除${labelPrefix}`}
                        aria-label={`删除${labelPrefix}`}
                        onClick={() => void handleDeleteRule(rule)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <div className="automation-fields-row">
                      <label>
                        规则名称
                        <input
                          type="text"
                          required
                          maxLength={64}
                          value={rule.name}
                          aria-label={`${labelPrefix}名称`}
                          onChange={e => updateRule(rule.id, { name: e.target.value })}
                        />
                      </label>
                      <label>
                        监测指标
                        <select
                          aria-label={`${labelPrefix}监测指标`}
                          value={rule.metric}
                          onChange={e => updateRule(rule.id, { metric: e.target.value as SensorKey })}
                        >
                          {SENSOR_KEYS.map(key => (
                            <option key={key} value={key}>{METRICS[key].name}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        联动设备
                        <select
                          aria-label={`${labelPrefix}联动设备`}
                          value={rule.device}
                          onChange={e => updateRule(rule.id, { device: e.target.value as DeviceName })}
                        >
                          {DEVICE_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        触发方向
                        <select
                          aria-label={`${labelPrefix}触发方向`}
                          value={rule.direction}
                          onChange={e => updateRule(rule.id, { direction: e.target.value as AutomationDirection })}
                        >
                          <option value="below">低值开启 / 高值关闭</option>
                          <option value="above">高值开启 / 低值关闭</option>
                        </select>
                      </label>
                    </div>

                    <div className="automation-thresholds-row">
                      <label>
                        开启阈值（{unit}）
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          value={rule.trigger_threshold}
                          aria-label={`${labelPrefix}开启阈值`}
                          onChange={e => updateRule(rule.id, { trigger_threshold: e.target.value })}
                        />
                      </label>
                      <label>
                        关闭阈值（{unit}）
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          value={rule.release_threshold}
                          aria-label={`${labelPrefix}关闭阈值`}
                          onChange={e => updateRule(rule.id, { release_threshold: e.target.value })}
                        />
                      </label>
                      <label>
                        防抖冷却（秒）
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          value={rule.cooldown_seconds}
                          aria-label={`${labelPrefix}冷却秒数`}
                          onChange={e => updateRule(rule.id, { cooldown_seconds: e.target.value })}
                        />
                      </label>
                    </div>

                    <p className={hint.valid ? 'automation-hint' : 'error-text'}>{hint.text}</p>
                    <p className="muted small-text">
                      最近触发：{formatRuleTime(rule.last_triggered_at)}
                    </p>
                  </fieldset>
                );
              })}
            </div>
          )}

          <div className="alert-dialog-actions">
            <button type="button" className="button" onClick={onClose}>取消</button>
            <button
              type="submit"
              className="button primary"
              disabled={saving || !rules?.length}
            >
              {saving ? '正在保存…' : '保存规则'}
            </button>
          </div>
          </form>
        </>
      )}
    </div>
  );
}
