import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, Settings2 } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Sheet from '../../ui/Sheet';
import TextField from '../../ui/TextField';
import { ScreenHeader } from './ScreenHeader';
import { useStudioUi } from '../ui/theme';
import {
  KeyAlert,
  KeyUsageItem,
  ackKeyAlert,
  fetchKeyUsage,
  saveKeyLimits
} from '../api/studioClient';

/** 屏幕内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: 'API 用量',
    desc: '只监控你自己的 Key 流量：请求、Token、错误率与阈值报警',
    refresh: '刷新',
    todayRequests: '今日请求',
    todayTokens: '今日 Token',
    errorRate: '错误率',
    loading: '正在加载用量…',
    emptyTitle: '还没有可监控的 Key',
    emptyHint: '先在「模型市场」里为厂商配置密钥，之后每次生成都会自动记账。',
    configured: '已配置',
    thresholds: '阈值',
    requests: '请求',
    unlimited: ' · 不限',
    noRecent: '近 7 天暂无记录',
    alerts: '报警',
    pending: '条未处理',
    noAlerts: '暂无报警，一切正常。',
    critical: '严重',
    warning: '提醒',
    ack: '确认',
    acked: '已确认',
    thresholdTitle: '告警阈值',
    saveThresholds: '保存阈值',
    dailyTokens: '每日 Token 上限',
    dailyTokensHint: '0 表示不限制，达到 80% 提醒、100% 严重报警',
    dailyRequests: '每日请求上限',
    dailyRequestsHint: '0 表示不限制',
    errorRateLabel: '错误率阈值（%）',
    errorRateHint: '当天请求数 ≥ 5 时生效',
    enableAlerts: '启用该 Key 的报警',
    loadFailed: '用量加载失败',
    thresholdSaved: '阈值已保存',
    saveFailed: '保存失败',
    actionFailed: '操作失败'
  },
  en: {
    title: 'Usage',
    desc: 'Monitor your own API keys only: requests, tokens, error rate, and threshold alerts',
    refresh: 'Refresh',
    todayRequests: 'Requests today',
    todayTokens: 'Tokens today',
    errorRate: 'Error rate',
    loading: 'Loading usage…',
    emptyTitle: 'No keys to monitor yet',
    emptyHint: 'Add a provider key in Model Marketplace first — every generation is then tracked automatically.',
    configured: 'Configured',
    thresholds: 'Thresholds',
    requests: 'Requests',
    unlimited: ' · No limit',
    noRecent: 'No activity in the last 7 days',
    alerts: 'Alerts',
    pending: 'unhandled',
    noAlerts: 'No alerts. All clear.',
    critical: 'Critical',
    warning: 'Warning',
    ack: 'Acknowledge',
    acked: 'Acknowledged',
    thresholdTitle: 'Alert thresholds',
    saveThresholds: 'Save thresholds',
    dailyTokens: 'Daily token limit',
    dailyTokensHint: '0 means no limit; 80% raises a warning, 100% raises a critical alert',
    dailyRequests: 'Daily request limit',
    dailyRequestsHint: '0 means no limit',
    errorRateLabel: 'Error rate threshold (%)',
    errorRateHint: 'Applies when a day has 5 or more requests',
    enableAlerts: 'Enable alerts for this key',
    loadFailed: 'Failed to load usage',
    thresholdSaved: 'Thresholds saved',
    saveFailed: 'Save failed',
    actionFailed: 'Action failed'
  }
};

const fmt = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(n));

const UsageScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [keys, setKeys] = useState<KeyUsageItem[]>([]);
  const [alerts, setAlerts] = useState<KeyAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<KeyUsageItem | null>(null);
  const [form, setForm] = useState({ dailyTokens: '', dailyRequests: '', errorRatePct: '20', alertsEnabled: true });

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchKeyUsage();
      setKeys(data.keys || []);
      setAlerts(data.alerts || []);
    } catch (err: any) {
      setError(err?.message || s.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const totalRequests = keys.reduce((sum, k) => sum + k.requests, 0);
  const totalTokens = keys.reduce((sum, k) => sum + k.tokens, 0);
  const totalErrors = keys.reduce((sum, k) => sum + k.errors, 0);
  const errorRate = totalRequests > 0 ? (totalErrors / totalRequests) * 100 : 0;

  const openEditor = (key: KeyUsageItem) => {
    setEditing(key);
    setForm({
      dailyTokens: key.limits.dailyTokens ? String(key.limits.dailyTokens) : '',
      dailyRequests: key.limits.dailyRequests ? String(key.limits.dailyRequests) : '',
      errorRatePct: String(key.limits.errorRatePct || 20),
      alertsEnabled: key.limits.alertsEnabled
    });
  };

  const saveLimits = async () => {
    if (!editing) return;
    try {
      await saveKeyLimits({
        keyId: editing.keyId,
        dailyTokens: Number(form.dailyTokens) || 0,
        dailyRequests: Number(form.dailyRequests) || 0,
        errorRatePct: Number(form.errorRatePct) || 20,
        alertsEnabled: form.alertsEnabled
      });
      setEditing(null);
      onNotify?.(s.thresholdSaved);
      load();
    } catch (err: any) {
      onNotify?.(err?.message || s.saveFailed);
    }
  };

  const ack = async (alert: KeyAlert) => {
    try {
      await ackKeyAlert(alert.id);
      setAlerts((prev) => prev.map((item) => item.id === alert.id ? { ...item, acknowledged: true } : item));
    } catch (err: any) {
      onNotify?.(err?.message || s.actionFailed);
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <ScreenHeader
        title={s.title}
        desc={s.desc}
        actions={
          <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} onClick={load}>
            {s.refresh}
          </Button>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>
        {[
          { label: s.todayRequests, value: fmt(totalRequests) },
          { label: s.todayTokens, value: fmt(totalTokens) },
          { label: s.errorRate, value: `${errorRate.toFixed(1)}%` }
        ].map((item) => (
          <Card key={item.label}>
            <div className="kb-caption">{item.label}</div>
            <div className="kb-num" style={{ fontSize: 24, fontWeight: 600, marginTop: 4 }}>{item.value}</div>
          </Card>
        ))}
      </div>

      {error && (
        <div className="notice notice--warn" style={{ marginBottom: 16 }}>
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="kb-caption" style={{ padding: 24, textAlign: 'center' }}>{s.loading}</div>
      ) : keys.length === 0 ? (
        <Card>
          <p className="kb-body" style={{ margin: 0 }}>{s.emptyTitle}</p>
          <p className="kb-caption" style={{ marginTop: 4 }}>{s.emptyHint}</p>
        </Card>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {keys.map((key) => {
            const tokenPct = key.limits.dailyTokens > 0 ? Math.min(100, (key.tokens / key.limits.dailyTokens) * 100) : 0;
            const reqPct = key.limits.dailyRequests > 0 ? Math.min(100, (key.requests / key.limits.dailyRequests) * 100) : 0;
            const keyErrorRate = key.requests > 0 ? (key.errors / key.requests) * 100 : 0;
            const maxTokens = Math.max(1, ...key.series.map((p) => p.tokens));

            return (
              <Card key={key.keyId}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="kb-subtitle" style={{ fontSize: 14 }}>{key.providerKey}</span>
                  <Chip>{key.hint || s.configured}</Chip>
                  <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Chip tone={keyErrorRate >= key.limits.errorRatePct ? 'warn' : 'ok'} dot>
                      {s.errorRate} {keyErrorRate.toFixed(1)}%
                    </Chip>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Settings2 size={13} />}
                      onClick={() => openEditor(key)}
                    >
                      {s.thresholds}
                    </Button>
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 10, marginTop: 12 }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--kb-text-3)' }}>
                      <span>Token</span>
                      <span className="kb-num">{fmt(key.tokens)}{key.limits.dailyTokens ? ` / ${fmt(key.limits.dailyTokens)}` : s.unlimited}</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: 'var(--kb-surface-2)', marginTop: 6, overflow: 'hidden' }}>
                      <div style={{ width: `${tokenPct}%`, height: '100%', background: tokenPct >= 100 ? 'var(--kb-err)' : tokenPct >= 80 ? 'var(--kb-warn)' : 'var(--kb-accent)' }} />
                    </div>
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--kb-text-3)' }}>
                      <span>{s.requests}</span>
                      <span className="kb-num">{key.requests}{key.limits.dailyRequests ? ` / ${key.limits.dailyRequests}` : s.unlimited}</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: 'var(--kb-surface-2)', marginTop: 6, overflow: 'hidden' }}>
                      <div style={{ width: `${reqPct}%`, height: '100%', background: reqPct >= 100 ? 'var(--kb-err)' : reqPct >= 80 ? 'var(--kb-warn)' : 'var(--kb-accent)' }} />
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 32, marginTop: 14 }}>
                  {key.series.length === 0 && <span className="kb-caption">{s.noRecent}</span>}
                  {key.series.map((point) => (
                    <div
                      key={point.day}
                      title={`${point.day} · ${point.tokens} token`}
                      style={{
                        width: 14, borderRadius: 3,
                        height: `${Math.max(6, (point.tokens / maxTokens) * 28)}px`,
                        background: 'var(--kb-surface-3)'
                      }}
                    />
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div style={{ marginTop: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span className="kb-label">{s.alerts}</span>
          <Chip>{alerts.filter((a) => !a.acknowledged).length} {s.pending}</Chip>
        </div>
        {alerts.length === 0 ? (
          <Card><span className="kb-caption">{s.noAlerts}</span></Card>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {alerts.map((alert) => (
              <Card key={alert.id} style={{ padding: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Chip tone={alert.level === 'critical' ? 'err' : 'warn'} dot>
                    {alert.level === 'critical' ? s.critical : s.warning}
                  </Chip>
                  <span className="kb-body" style={{ fontSize: 12.5 }}>{alert.message}</span>
                  {!alert.acknowledged ? (
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={() => ack(alert)}>
                      {s.ack}
                    </Button>
                  ) : (
                    <span className="kb-caption" style={{ marginLeft: 'auto' }}>{s.acked}</span>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Sheet
        open={!!editing}
        title={`${s.thresholdTitle} · ${editing?.providerKey || ''}`}
        onClose={() => setEditing(null)}
        footer={<Button block onClick={saveLimits}>{s.saveThresholds}</Button>}
      >
        <div style={{ display: 'grid', gap: 14 }}>
          <TextField
            label={s.dailyTokens}
            hint={s.dailyTokensHint}
            value={form.dailyTokens}
            inputMode="numeric"
            onChange={(e) => setForm({ ...form, dailyTokens: e.target.value })}
          />
          <TextField
            label={s.dailyRequests}
            hint={s.dailyRequestsHint}
            value={form.dailyRequests}
            inputMode="numeric"
            onChange={(e) => setForm({ ...form, dailyRequests: e.target.value })}
          />
          <TextField
            label={s.errorRateLabel}
            hint={s.errorRateHint}
            value={form.errorRatePct}
            inputMode="numeric"
            onChange={(e) => setForm({ ...form, errorRatePct: e.target.value })}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--kb-text-2)' }}>
            <input
              type="checkbox"
              checked={form.alertsEnabled}
              onChange={(e) => setForm({ ...form, alertsEnabled: e.target.checked })}
              style={{ accentColor: 'var(--kb-accent)' }}
            />
            {s.enableAlerts}
          </label>
        </div>
      </Sheet>
    </div>
  );
};

export default UsageScreen;
