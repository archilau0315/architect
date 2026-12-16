import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { DeliveryState, DeliveryVersion, approveProjectG3, fetchProjectDelivery } from '../api/studioClient';

const shortTime = (value?: string | null) => (value ? String(value).replace('T', ' ').slice(0, 16) : '-');

/** 项目交付版本 + G3 最终审批 */
const DeliveryPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const [state, setState] = useState<DeliveryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setState(await fetchProjectDelivery(projectId));
    } catch (err: any) {
      onNotify?.(err?.message || '交付版本加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void load();
  }, [projectId]);

  const approve = async (version: DeliveryVersion) => {
    if (!window.confirm(`确认 G3：将 ${version.title} 的草稿版本转为最终交付（final）？`)) return;
    setBusy(true);
    try {
      setState(await approveProjectG3(projectId, { versionIds: [version.id] }));
      onNotify?.('G3 已确认');
    } catch (err: any) {
      onNotify?.(err?.message || 'G3 确认失败');
    } finally {
      setBusy(false);
    }
  };

  const approveAll = async () => {
    if (!window.confirm('确认 G3：将所有待确认草稿版本转为最终交付（final）？')) return;
    setBusy(true);
    try {
      setState(await approveProjectG3(projectId, {}));
      onNotify?.('G3 已确认，全部草稿转为最终版本');
    } catch (err: any) {
      onNotify?.(err?.message || 'G3 确认失败');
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
        <span className="kb-label">交付版本与 G3</span>
        {g3 && <Chip tone={g3.approved ? 'ok' : 'warn'} dot>{g3.approved ? 'G3 已确认' : g3.pendingDraftCount > 0 ? `待 G3（草稿 ${g3.pendingDraftCount}）` : '未 G3'}</Chip>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {drafts.length > 1 && (
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={approveAll}>全部确认 G3</Button>
          )}
        </span>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}
      {!loading && versions.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>还没有交付版本。在任务项生成 PPTX/HTML 交付物后，这里会出现版本草稿；确认 G3 后转为最终版本（final）。</p>
      )}

      {versions.map((v) => (
        <div key={v.id} style={{ padding: '8px 0', borderTop: '1px solid var(--kb-line)', display: 'grid', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="kb-body" style={{ fontSize: 13 }}>{v.title}</span>
            <Chip style={{ fontSize: 11 }}>{(v.formats || []).join('/')} · v{v.version}</Chip>
            <Chip tone={v.status === 'final' ? 'ok' : 'warn'} style={{ fontSize: 11 }}>{v.status === 'final' ? 'final' : '草稿'}</Chip>
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              {v.status === 'draft' && (
                <Button size="sm" variant="tonal" loading={busy} style={{ height: 24, padding: '0 8px' }} onClick={() => approve(v)}>
                  确认此版本 G3
                </Button>
              )}
            </span>
          </div>
          <span className="kb-caption">
            生成于 {shortTime(v.createdAt)}
            {v.status === 'final' && v.approvedAt ? ` · G3 通过 ${shortTime(v.approvedAt)}` : ''}
            {v.manifest ? ` · 来源资料 ${v.manifest.knowledgeSourceCount ?? 0} · 模型调用 ${v.manifest.modelCallCount ?? 0}` : ''}
            {v.manifest?.backfilled ? ' · 历史回填' : ''}
          </span>
        </div>
      ))}

      {g3 && !g3.approved && versions.length > 0 && (
        <p className="kb-caption" style={{ marginTop: 8, marginBottom: 0 }}>
          存在未确认的交付草稿，G3 尚未通过；未通过前这些版本保持草稿状态，不会标记为最终交付。
        </p>
      )}
    </Card>
  );
};

export default DeliveryPanel;
