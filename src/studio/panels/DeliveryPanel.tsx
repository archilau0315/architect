import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { useStudioUi } from '../ui/theme';
import { DeliveryState, DeliveryVersion, approveProjectG3, fetchProjectDelivery } from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '交付版本与 G3',
    g3Confirmed: 'G3 已确认',
    g3NotConfirmed: '未 G3',
    approveAll: '全部确认 G3',
    loading: '加载中…',
    empty: '还没有交付版本。在任务项生成 PPTX/HTML 交付物后，这里会出现版本草稿；确认 G3 后转为最终版本（final）。',
    draft: '草稿',
    confirmOne: '确认此版本 G3',
    backfilled: '历史回填',
    pendingNote: '存在未确认的交付草稿，G3 尚未通过；未通过前这些版本保持草稿状态，不会标记为最终交付。',
    loadFailed: '交付版本加载失败',
    g3Done: 'G3 已确认',
    g3AllDone: 'G3 已确认，全部草稿转为最终版本',
    g3Failed: 'G3 确认失败',
    confirmAllAsk: '确认 G3：将所有待确认草稿版本转为最终交付（final）？'
  },
  en: {
    title: 'Deliverable versions & G3',
    g3Confirmed: 'G3 confirmed',
    g3NotConfirmed: 'G3 pending',
    approveAll: 'Confirm G3 for all',
    loading: 'Loading…',
    empty: 'No deliverable versions yet. Once a task produces a PPTX/HTML deliverable, a draft version appears here; confirming G3 promotes it to final.',
    draft: 'Draft',
    confirmOne: 'Confirm G3',
    backfilled: 'Backfilled',
    pendingNote: 'Some drafts are still unconfirmed, so G3 has not passed. These versions stay in draft and are not marked as final until G3 is confirmed.',
    loadFailed: 'Could not load deliverable versions',
    g3Done: 'G3 confirmed',
    g3AllDone: 'G3 confirmed — all drafts promoted to final',
    g3Failed: 'Could not confirm G3',
    confirmAllAsk: 'Confirm G3: promote every pending draft to final?'
  }
};

const shortTime = (value?: string | null) => (value ? String(value).replace('T', ' ').slice(0, 16) : '-');

/** 项目交付版本 + G3 最终审批 */
const DeliveryPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [state, setState] = useState<DeliveryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setState(await fetchProjectDelivery(projectId));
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

  const approve = async (version: DeliveryVersion) => {
    const ask = zh
      ? `确认 G3：将 ${version.title} 的草稿版本转为最终交付（final）？`
      : `Confirm G3: promote the draft of "${version.title}" to final?`;
    if (!window.confirm(ask)) return;
    setBusy(true);
    try {
      setState(await approveProjectG3(projectId, { versionIds: [version.id] }));
      onNotify?.(s.g3Done);
    } catch (err: any) {
      onNotify?.(err?.message || s.g3Failed);
    } finally {
      setBusy(false);
    }
  };

  const approveAll = async () => {
    if (!window.confirm(s.confirmAllAsk)) return;
    setBusy(true);
    try {
      setState(await approveProjectG3(projectId, {}));
      onNotify?.(s.g3AllDone);
    } catch (err: any) {
      onNotify?.(err?.message || s.g3Failed);
    } finally {
      setBusy(false);
    }
  };

  const versions = state?.versions || [];
  const g3 = state?.g3;
  const drafts = versions.filter((v) => v.status === 'draft');

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        {g3 && (
          <Chip tone={g3.approved ? 'ok' : 'warn'} dot>
            {g3.approved
              ? s.g3Confirmed
              : g3.pendingDraftCount > 0
                ? (zh ? `待 G3（草稿 ${g3.pendingDraftCount}）` : `G3 pending (${g3.pendingDraftCount})`)
                : s.g3NotConfirmed}
          </Chip>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {drafts.length > 1 && (
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={approveAll}>{s.approveAll}</Button>
          )}
        </span>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}
      {!loading && versions.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>{s.empty}</p>
      )}

      {versions.map((v) => (
        <div key={v.id} style={{ padding: '8px 0', borderTop: '1px solid var(--kb-line)', display: 'grid', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="kb-body" style={{ fontSize: 13 }}>{v.title}</span>
            <Chip style={{ fontSize: 11 }}>{(v.formats || []).join('/')} · v{v.version}</Chip>
            <Chip tone={v.status === 'final' ? 'ok' : 'warn'} style={{ fontSize: 11 }}>{v.status === 'final' ? 'final' : s.draft}</Chip>
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              {v.status === 'draft' && (
                <Button size="sm" variant="tonal" loading={busy} style={{ height: 24, padding: '0 8px' }} onClick={() => approve(v)}>
                  {s.confirmOne}
                </Button>
              )}
            </span>
          </div>
          <span className="kb-caption">
            {zh ? `生成于 ${shortTime(v.createdAt)}` : `Created ${shortTime(v.createdAt)}`}
            {v.status === 'final' && v.approvedAt ? (zh ? ` · G3 通过 ${shortTime(v.approvedAt)}` : ` · G3 passed ${shortTime(v.approvedAt)}`) : ''}
            {v.manifest
              ? (zh
                ? ` · 来源资料 ${v.manifest.knowledgeSourceCount ?? 0} · 模型调用 ${v.manifest.modelCallCount ?? 0}`
                : ` · Sources ${v.manifest.knowledgeSourceCount ?? 0} · Model calls ${v.manifest.modelCallCount ?? 0}`)
              : ''}
            {v.manifest?.backfilled ? ` · ${s.backfilled}` : ''}
          </span>
        </div>
      ))}

      {g3 && !g3.approved && versions.length > 0 && (
        <p className="kb-caption" style={{ marginTop: 8, marginBottom: 0 }}>
          {s.pendingNote}
        </p>
      )}
    </Card>
  );
};

export default DeliveryPanel;
