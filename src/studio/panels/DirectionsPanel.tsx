import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { useStudioUi } from '../ui/theme';
import {
  DirectionsState,
  DirectionCandidate,
  generateDirections,
  fetchDirections,
  rejectDirection,
  selectDirection
} from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '设计方向（G2）',
    g2Confirmed: 'G2 已确认',
    staleConfirm: '需按最新 Brief 重新确认',
    regenerate: '重新生成',
    generate: '生成方向候选',
    loading: '加载中…',
    needBrief: '请先在上方生成并确认设计 Brief（G1），再生成方向。',
    needGenerate: '基于当前 Brief 版本生成 2–3 个并列方向，比较后选定一个即完成 G2。',
    compare: '比较：',
    pros: '优点：',
    cons: '代价：',
    assumptions: '待确认：',
    select: '选定此方向（G2）',
    reject: '否决',
    loadFailed: '方向加载失败',
    actionFailed: '操作失败',
    msgSelected: 'G2 已确认，方向已选定',
    msgRejected: '已否决该方向',
    msgRegenerated: '已重新生成方向候选',
    msgGenerated: '已生成方向候选',
    confirmRegenerate: '重新生成会归档当前候选与已选定方向，G2 需重新确认。继续？'
  },
  en: {
    title: 'Directions (G2)',
    g2Confirmed: 'G2 confirmed',
    staleConfirm: 'Re-confirm with the latest brief',
    regenerate: 'Regenerate',
    generate: 'Generate candidates',
    loading: 'Loading…',
    needBrief: 'Generate and confirm the design brief (G1) above before creating directions.',
    needGenerate: 'Generate 2–3 parallel directions from the current brief, then select one to complete G2.',
    compare: 'Compare: ',
    pros: 'Pros: ',
    cons: 'Trade-offs: ',
    assumptions: 'Open questions: ',
    select: 'Select this direction (G2)',
    reject: 'Reject',
    loadFailed: 'Could not load directions',
    actionFailed: 'Something went wrong',
    msgSelected: 'G2 confirmed — direction selected',
    msgRejected: 'Direction rejected',
    msgRegenerated: 'Direction candidates regenerated',
    msgGenerated: 'Direction candidates generated',
    confirmRegenerate: 'Regenerating archives the current candidates and the selected direction, and G2 must be confirmed again. Continue?'
  }
};

/** 方向状态码 → 文案（中英各一份） */
const STATUS_LABEL: Record<string, { zh: string; en: string }> = {
  proposed: { zh: '候选', en: 'Proposed' },
  approved: { zh: 'G2 已确认', en: 'G2 confirmed' },
  rejected: { zh: '已否决', en: 'Rejected' },
  archived: { zh: '已归档', en: 'Archived' }
};

/** 方向面板：并列候选对比 -> 选定 = G2；重新选择保留历史 */
const DirectionsPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const statusLabel = (status: string) => {
    const entry = STATUS_LABEL[status];
    return entry ? (zh ? entry.zh : entry.en) : status;
  };
  const [state, setState] = useState<DirectionsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchDirections(projectId)
      .then((data) => alive && setState(data))
      .catch((err) => onNotify?.(err?.message || s.loadFailed))
      .finally(() => alive && setLoading(false));
    const onBriefUpdated = () => {
      fetchDirections(projectId).then((data) => alive && setState(data)).catch(() => {});
    };
    window.addEventListener('studio:brief-updated', onBriefUpdated);
    return () => {
      alive = false;
      window.removeEventListener('studio:brief-updated', onBriefUpdated);
    };
  }, [projectId]);

  const run = async (action: () => Promise<DirectionsState>, done: string) => {
    setBusy(true);
    try {
      setState(await action());
      onNotify?.(done);
    } catch (err: any) {
      onNotify?.(err?.message || s.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const current = (state?.directions || []).filter((d) => d.status === 'proposed' || d.status === 'approved');
  const history = (state?.directions || []).filter((d) => d.status === 'rejected' || d.status === 'archived');
  const g1Approved = Boolean(state?.g2.g1Approved);
  const g2Approved = Boolean(state?.g2.approved);
  const approvedDirection = (state?.directions || []).find((d) => d.id === state?.g2.directionId) || null;
  const staleApproved = current.some((d) => d.status === 'approved' && !g2Approved);

  const card = (direction: DirectionCandidate) => {
    const p = direction.payload || {};
    const refs = [
      p.comparison?.landUse && (zh ? `用地 ${p.comparison.landUse}` : `Land use ${p.comparison.landUse}`),
      p.comparison?.cost && (zh ? `造价 ${p.comparison.cost}` : `Cost ${p.comparison.cost}`),
      p.comparison?.privacy && (zh ? `私密 ${p.comparison.privacy}` : `Privacy ${p.comparison.privacy}`)
    ].filter(Boolean);
    return (
      <div key={direction.id} style={{ padding: 12, border: '1px solid var(--kb-line)', borderRadius: 10, display: 'grid', gap: 6, alignContent: 'start' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="kb-body" style={{ fontWeight: 600, fontSize: 14 }}>{direction.title}</span>
          <Chip tone={direction.status === 'approved' ? 'accent' : direction.status === 'proposed' ? 'neutral' : 'warn'} style={{ marginLeft: 'auto', fontSize: 11 }}>
            {statusLabel(direction.status)}
          </Chip>
        </div>
        <p className="kb-caption" style={{ margin: 0, lineHeight: 1.6 }}>{direction.summary}</p>
        {p.keywords && p.keywords.length > 0 && (
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{p.keywords.map((k) => <Chip key={k} style={{ fontSize: 11 }}>{k}</Chip>)}</div>
        )}
        {refs.length > 0 && <span className="kb-caption">{s.compare}{refs.join(' · ')}</span>}
        {p.pros && p.pros.length > 0 && <span className="kb-caption">{s.pros}{p.pros.join(zh ? '；' : ', ')}</span>}
        {p.cons && p.cons.length > 0 && <span className="kb-caption">{s.cons}{p.cons.join(zh ? '；' : ', ')}</span>}
        {p.assumptions && p.assumptions.length > 0 && <span className="kb-caption">{s.assumptions}{p.assumptions.join(zh ? '、' : ', ')}</span>}
        {direction.status === 'proposed' && (
          <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => run(() => selectDirection(direction.id), s.msgSelected)}>
              {s.select}
            </Button>
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => run(() => rejectDirection(direction.id), s.msgRejected)}>
              {s.reject}
            </Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        {g2Approved && <Chip tone="accent">{s.g2Confirmed}</Chip>}
        {!g2Approved && staleApproved && <Chip tone="warn">{s.staleConfirm}</Chip>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {g1Approved && current.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              loading={busy}
              style={{ height: 26 }}
              onClick={() => {
                if (window.confirm(s.confirmRegenerate)) {
                  void run(() => generateDirections(projectId, true), s.msgRegenerated);
                }
              }}
            >
              {s.regenerate}
            </Button>
          )}
          {g1Approved && current.length === 0 && (
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => run(() => generateDirections(projectId), s.msgGenerated)}>
              {s.generate}
            </Button>
          )}
        </span>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}
      {!loading && !g1Approved && (
        <p className="kb-caption" style={{ margin: 0 }}>{s.needBrief}</p>
      )}
      {!loading && g1Approved && current.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>{s.needGenerate}</p>
      )}
      {!loading && current.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
          {current.map(card)}
        </div>
      )}
      {approvedDirection && (
        <p className="kb-caption" style={{ marginTop: 8, marginBottom: 0 }}>
          {zh
            ? `当前已选定：${approvedDirection.title}（基于 Brief 版本 ${approvedDirection.briefVersionId}）。可改选其他候选，历史选择会保留。`
            : `Selected: ${approvedDirection.title} (based on brief version ${approvedDirection.briefVersionId}). You can switch to another candidate; the history is kept.`}
        </p>
      )}
      {history.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary className="kb-caption">{zh ? `历史方向（${history.length}）` : `Past directions (${history.length})`}</summary>
          <div style={{ display: 'grid', gap: 4, marginTop: 6 }}>
            {history.map((d) => (
              <div key={d.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className="kb-caption">{d.title}</span>
                <Chip style={{ fontSize: 10 }}>{statusLabel(d.status)}</Chip>
                {d.supersededBy && <span className="kb-caption">{zh ? `被 #${d.supersededBy} 替代` : `Replaced by #${d.supersededBy}`}</span>}
              </div>
            ))}
          </div>
        </details>
      )}
    </Card>
  );
};

export default DirectionsPanel;
