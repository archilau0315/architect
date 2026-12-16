import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import {
  ProjectConsent,
  ProjectModelCall,
  listProjectConsents,
  listProjectModelCalls,
  revokeConsent
} from '../api/studioClient';

const PURPOSE: Record<string, string> = {
  chat: '对话/文本', vision: '识图解读', image: '图片生成', video: '视频生成', audio: '音频', search: '搜索', skill_extract: '技能抽取'
};
const STATUS: Record<string, { label: string; tone: 'ok' | 'warn' | 'err' | 'neutral' }> = {
  granted: { label: '已同意', tone: 'ok' },
  denied: { label: '已拒绝', tone: 'warn' },
  revoked: { label: '已撤销', tone: 'err' },
  expired: { label: '已过期', tone: 'neutral' },
  succeeded: { label: '成功', tone: 'ok' },
  running: { label: '进行中', tone: 'neutral' },
  failed: { label: '失败', tone: 'err' }
};

const shortTime = (value?: string | null) => (value ? String(value).replace('T', ' ').slice(0, 16) : '-');

/** 项目数据外发：同意记录（可撤销）与最近模型调用记录 */
const ConsentPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const [consents, setConsents] = useState<ProjectConsent[]>([]);
  const [calls, setCalls] = useState<ProjectModelCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [nextConsents, nextCalls] = await Promise.all([listProjectConsents(projectId), listProjectModelCalls(projectId)]);
      setConsents(nextConsents);
      setCalls(nextCalls);
    } catch (err: any) {
      onNotify?.(err?.message || '数据外发记录加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void load();
  }, [projectId]);

  const revoke = async (consent: ProjectConsent) => {
    if (!window.confirm(`撤销 ${consent.provider}/${consent.model} 的「${PURPOSE[consent.purpose] || consent.purpose}」同意？撤销后该用途需重新确认。`)) return;
    setBusy(true);
    try {
      await revokeConsent(consent.id);
      onNotify?.('已撤销同意');
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '撤销失败');
    } finally {
      setBusy(false);
    }
  };

  const active = consents.filter((c) => c.status === 'granted');

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">数据外发与模型调用</span>
        <Chip tone={active.length > 0 ? 'ok' : 'neutral'} style={{ fontSize: 11 }}>有效同意 {active.length}</Chip>
        <Button size="sm" variant="ghost" loading={busy} style={{ marginLeft: 'auto', height: 26 }} onClick={() => { setBusy(true); void load().finally(() => setBusy(false)); }}>
          刷新
        </Button>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}

      {!loading && consents.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>还没有数据外发同意记录。外部调用被网关拦下时，弹窗同意后会记录在这里。</p>
      )}

      {!loading && consents.map((consent) => {
        const status = STATUS[consent.status] || { label: consent.status, tone: 'neutral' as const };
        return (
          <div key={consent.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
            <Chip tone={status.tone} style={{ fontSize: 11 }}>{status.label}</Chip>
            <span className="kb-body" style={{ fontSize: 13 }}>{PURPOSE[consent.purpose] || consent.purpose}</span>
            <span className="kb-caption">{consent.provider} / {consent.model}</span>
            {consent.feeEstimate != null && <span className="kb-caption">费用 {consent.feeEstimate} {consent.currency || ''}</span>}
            <span className="kb-caption">{consent.expiresAt ? `有效至 ${shortTime(consent.expiresAt)}` : '长期有效'}</span>
            <span className="kb-caption" style={{ marginLeft: 'auto' }}>{shortTime(consent.createdAt)}</span>
            {consent.status === 'granted' && (
              <Button size="sm" variant="ghost" loading={busy} style={{ height: 24, padding: '0 8px' }} onClick={() => revoke(consent)}>撤销</Button>
            )}
          </div>
        );
      })}

      <div style={{ marginTop: 12 }}>
        <span className="kb-caption">最近模型调用</span>
        {!loading && calls.length === 0 && <p className="kb-caption" style={{ margin: '4px 0 0' }}>还没有调用记录。</p>}
        {calls.slice(0, 10).map((call) => {
          const status = STATUS[call.status] || { label: call.status, tone: 'neutral' as const };
          return (
            <div key={call.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
              <Chip tone={status.tone} style={{ fontSize: 11 }}>{status.label}</Chip>
              <span className="kb-caption">{PURPOSE[call.purpose] || call.purpose}</span>
              <span className="kb-caption">{call.provider} / {call.model}</span>
              {call.errorCode && <span className="kb-caption" style={{ color: 'var(--kb-err, #b91c1c)' }}>{call.errorCode}</span>}
              <span className="kb-caption" style={{ marginLeft: 'auto' }}>{shortTime(call.startedAt || call.createdAt)}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
};

export default ConsentPanel;
