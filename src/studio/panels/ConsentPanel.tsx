import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { useStudioUi } from '../ui/theme';
import {
  ProjectConsent,
  ProjectModelCall,
  listProjectConsents,
  listProjectModelCalls,
  revokeConsent
} from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '数据外发与模型调用',
    refresh: '刷新',
    loading: '加载中…',
    emptyConsents: '还没有数据外发同意记录。外部调用被网关拦下时，弹窗同意后会记录在这里。',
    fee: '费用',
    longTerm: '长期有效',
    revoke: '撤销',
    recentCalls: '最近模型调用',
    emptyCalls: '还没有调用记录。',
    loadFailed: '数据外发记录加载失败',
    revokeDone: '已撤销同意',
    revokeFailed: '撤销失败'
  },
  en: {
    title: 'Data sharing & model calls',
    refresh: 'Refresh',
    loading: 'Loading…',
    emptyConsents: 'No data-sharing consents yet. When the gateway blocks an external call, the consents you approve in the dialog are recorded here.',
    fee: 'Cost',
    longTerm: 'No expiry',
    revoke: 'Revoke',
    recentCalls: 'Recent model calls',
    emptyCalls: 'No calls recorded yet.',
    loadFailed: 'Could not load data-sharing records',
    revokeDone: 'Consent revoked',
    revokeFailed: 'Could not revoke consent'
  }
};

/** 用途码 → 名称（中英各一份） */
const PURPOSE: Record<string, { zh: string; en: string }> = {
  chat: { zh: '对话/文本', en: 'Chat / text' },
  vision: { zh: '识图解读', en: 'Image understanding' },
  image: { zh: '图片生成', en: 'Image generation' },
  video: { zh: '视频生成', en: 'Video generation' },
  audio: { zh: '音频', en: 'Audio' },
  search: { zh: '搜索', en: 'Search' },
  skill_extract: { zh: '技能抽取', en: 'Skill extraction' }
};

/** 状态码 → 文案（中英各一份）+ 颜色语义 */
const STATUS: Record<string, { zh: string; en: string; tone: 'ok' | 'warn' | 'err' | 'neutral' }> = {
  granted: { zh: '已同意', en: 'Granted', tone: 'ok' },
  denied: { zh: '已拒绝', en: 'Denied', tone: 'warn' },
  revoked: { zh: '已撤销', en: 'Revoked', tone: 'err' },
  expired: { zh: '已过期', en: 'Expired', tone: 'neutral' },
  succeeded: { zh: '成功', en: 'Succeeded', tone: 'ok' },
  running: { zh: '进行中', en: 'Running', tone: 'neutral' },
  failed: { zh: '失败', en: 'Failed', tone: 'err' }
};

const shortTime = (value?: string | null) => (value ? String(value).replace('T', ' ').slice(0, 16) : '-');

/** 项目数据外发：同意记录（可撤销）与最近模型调用记录 */
const ConsentPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [consents, setConsents] = useState<ProjectConsent[]>([]);
  const [calls, setCalls] = useState<ProjectModelCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const purposeText = (purpose: string) => {
    const entry = PURPOSE[purpose];
    return entry ? (zh ? entry.zh : entry.en) : purpose;
  };

  const load = async () => {
    try {
      const [nextConsents, nextCalls] = await Promise.all([listProjectConsents(projectId), listProjectModelCalls(projectId)]);
      setConsents(nextConsents);
      setCalls(nextCalls);
    } catch (err: any) {
      onNotify?.(err?.message || s.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void load();
  }, [projectId]);

  const revoke = async (consent: ProjectConsent) => {
    const ask = zh
      ? `撤销 ${consent.provider}/${consent.model} 的「${purposeText(consent.purpose)}」同意？撤销后该用途需重新确认。`
      : `Revoke the "${purposeText(consent.purpose)}" consent for ${consent.provider}/${consent.model}? You will have to confirm this purpose again.`;
    if (!window.confirm(ask)) return;
    setBusy(true);
    try {
      await revokeConsent(consent.id);
      onNotify?.(s.revokeDone);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.revokeFailed);
    } finally {
      setBusy(false);
    }
  };

  const active = consents.filter((c) => c.status === 'granted');

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        <Chip tone={active.length > 0 ? 'ok' : 'neutral'} style={{ fontSize: 11 }}>{zh ? `有效同意 ${active.length}` : `Active consents ${active.length}`}</Chip>
        <Button size="sm" variant="ghost" loading={busy} style={{ marginLeft: 'auto', height: 26 }} onClick={() => { setBusy(true); void load().finally(() => setBusy(false)); }}>
          {s.refresh}
        </Button>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}

      {!loading && consents.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>{s.emptyConsents}</p>
      )}

      {!loading && consents.map((consent) => {
        const status = STATUS[consent.status] || { zh: consent.status, en: consent.status, tone: 'neutral' as const };
        return (
          <div key={consent.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
            <Chip tone={status.tone} style={{ fontSize: 11 }}>{zh ? status.zh : status.en}</Chip>
            <span className="kb-body" style={{ fontSize: 13 }}>{purposeText(consent.purpose)}</span>
            <span className="kb-caption">{consent.provider} / {consent.model}</span>
            {consent.feeEstimate != null && <span className="kb-caption">{s.fee} {consent.feeEstimate} {consent.currency || ''}</span>}
            <span className="kb-caption">{consent.expiresAt ? (zh ? `有效至 ${shortTime(consent.expiresAt)}` : `Valid until ${shortTime(consent.expiresAt)}`) : s.longTerm}</span>
            <span className="kb-caption" style={{ marginLeft: 'auto' }}>{shortTime(consent.createdAt)}</span>
            {consent.status === 'granted' && (
              <Button size="sm" variant="ghost" loading={busy} style={{ height: 24, padding: '0 8px' }} onClick={() => revoke(consent)}>{s.revoke}</Button>
            )}
          </div>
        );
      })}

      <div style={{ marginTop: 12 }}>
        <span className="kb-caption">{s.recentCalls}</span>
        {!loading && calls.length === 0 && <p className="kb-caption" style={{ margin: '4px 0 0' }}>{s.emptyCalls}</p>}
        {calls.slice(0, 10).map((call) => {
          const status = STATUS[call.status] || { zh: call.status, en: call.status, tone: 'neutral' as const };
          return (
            <div key={call.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
              <Chip tone={status.tone} style={{ fontSize: 11 }}>{zh ? status.zh : status.en}</Chip>
              <span className="kb-caption">{purposeText(call.purpose)}</span>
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
