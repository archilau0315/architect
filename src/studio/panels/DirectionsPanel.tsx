import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import {
  DirectionsState,
  DirectionCandidate,
  generateDirections,
  fetchDirections,
  rejectDirection,
  selectDirection
} from '../api/studioClient';

const STATUS_LABEL: Record<string, string> = { proposed: '候选', approved: 'G2 已确认', rejected: '已否决', archived: '已归档' };

/** 方向面板：并列候选对比 -> 选定 = G2；重新选择保留历史 */
const DirectionsPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const [state, setState] = useState<DirectionsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchDirections(projectId)
      .then((data) => alive && setState(data))
      .catch((err) => onNotify?.(err?.message || '方向加载失败'))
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
      onNotify?.(err?.message || '操作失败');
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
    const refs = [p.comparison?.landUse && `用地 ${p.comparison.landUse}`, p.comparison?.cost && `造价 ${p.comparison.cost}`, p.comparison?.privacy && `私密 ${p.comparison.privacy}`].filter(Boolean);
    return (
      <div key={direction.id} style={{ padding: 12, border: '1px solid var(--kb-line)', borderRadius: 10, display: 'grid', gap: 6, alignContent: 'start' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="kb-body" style={{ fontWeight: 600, fontSize: 14 }}>{direction.title}</span>
          <Chip tone={direction.status === 'approved' ? 'accent' : direction.status === 'proposed' ? 'neutral' : 'warn'} style={{ marginLeft: 'auto', fontSize: 11 }}>
            {STATUS_LABEL[direction.status] || direction.status}
          </Chip>
        </div>
        <p className="kb-caption" style={{ margin: 0, lineHeight: 1.6 }}>{direction.summary}</p>
        {p.keywords && p.keywords.length > 0 && (
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{p.keywords.map((k) => <Chip key={k} style={{ fontSize: 11 }}>{k}</Chip>)}</div>
        )}
        {refs.length > 0 && <span className="kb-caption">比较：{refs.join(' · ')}</span>}
        {p.pros && p.pros.length > 0 && <span className="kb-caption">优点：{p.pros.join('；')}</span>}
        {p.cons && p.cons.length > 0 && <span className="kb-caption">代价：{p.cons.join('；')}</span>}
        {p.assumptions && p.assumptions.length > 0 && <span className="kb-caption">待确认：{p.assumptions.join('、')}</span>}
        {direction.status === 'proposed' && (
          <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => run(() => selectDirection(direction.id), 'G2 已确认，方向已选定')}>
              选定此方向（G2）
            </Button>
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => run(() => rejectDirection(direction.id), '已否决该方向')}>
              否决
            </Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">设计方向（G2）</span>
        {g2Approved && <Chip tone="accent">G2 已确认</Chip>}
        {!g2Approved && staleApproved && <Chip tone="warn">需按最新 Brief 重新确认</Chip>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {g1Approved && current.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              loading={busy}
              style={{ height: 26 }}
              onClick={() => {
                if (window.confirm('重新生成会归档当前候选与已选定方向，G2 需重新确认。继续？')) {
                  void run(() => generateDirections(projectId, true), '已重新生成方向候选');
                }
              }}
            >
              重新生成
            </Button>
          )}
          {g1Approved && current.length === 0 && (
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => run(() => generateDirections(projectId), '已生成方向候选')}>
              生成方向候选
            </Button>
          )}
        </span>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}
      {!loading && !g1Approved && (
        <p className="kb-caption" style={{ margin: 0 }}>请先在上方生成并确认设计 Brief（G1），再生成方向。</p>
      )}
      {!loading && g1Approved && current.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>基于当前 Brief 版本生成 2–3 个并列方向，比较后选定一个即完成 G2。</p>
      )}
      {!loading && current.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
          {current.map(card)}
        </div>
      )}
      {approvedDirection && (
        <p className="kb-caption" style={{ marginTop: 8, marginBottom: 0 }}>
          当前已选定：{approvedDirection.title}（基于 Brief 版本 {approvedDirection.briefVersionId}）。可改选其他候选，历史选择会保留。
        </p>
      )}
      {history.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary className="kb-caption">历史方向（{history.length}）</summary>
          <div style={{ display: 'grid', gap: 4, marginTop: 6 }}>
            {history.map((d) => (
              <div key={d.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className="kb-caption">{d.title}</span>
                <Chip style={{ fontSize: 10 }}>{STATUS_LABEL[d.status] || d.status}</Chip>
                {d.supersededBy && <span className="kb-caption">被 #{d.supersededBy} 替代</span>}
              </div>
            ))}
          </div>
        </details>
      )}
    </Card>
  );
};

export default DirectionsPanel;
