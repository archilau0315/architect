import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import TextField from '../../ui/TextField';
import { SourceGrant, createSourceGrant, fetchSourceGrants, revokeSourceGrant } from '../api/studioClient';

const shortTime = (value?: string | null) => (value ? String(value).replace('T', ' ').slice(0, 16) : '-');

/** C-01：只读目录授权（项目当前目录），可撤销 */
const SourceGrantsPanel: React.FC<{ projectId: number; rootPath?: string | null; onNotify?: (msg: string) => void }> = ({ projectId, rootPath, onNotify }) => {
  const [grants, setGrants] = useState<SourceGrant[]>([]);
  const [excludes, setExcludes] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setGrants(await fetchSourceGrants(projectId));
    } catch (err: any) {
      onNotify?.(err?.message || '目录授权加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void load();
  }, [projectId]);

  const create = async () => {
    setBusy(true);
    try {
      const list = excludes.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
      await createSourceGrant(projectId, { rootPath: rootPath || undefined, excludes: list });
      onNotify?.('已创建只读目录授权');
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '创建授权失败');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (grant: SourceGrant) => {
    if (!window.confirm(`撤销目录授权「${grant.rootPath}」？撤销后该目录来源将不再参与检索。`)) return;
    setBusy(true);
    try {
      await revokeSourceGrant(grant.id);
      onNotify?.('已撤销目录授权');
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '撤销失败');
    } finally {
      setBusy(false);
    }
  };

  const active = grants.filter((g) => g.status === 'active');

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">目录只读授权</span>
        <Chip tone={active.length > 0 ? 'ok' : 'neutral'} style={{ fontSize: 11 }}>有效授权 {active.length}</Chip>
      </div>
      {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}
      {!loading && !rootPath && grants.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>项目还没有关联本地目录；关联目录后可在此创建只读授权（C-01）。</p>
      )}
      {!loading && rootPath && (
        <>
          <p className="kb-caption" style={{ margin: 0 }}>授权目录：{rootPath}（只读）</p>
          <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <TextField
              className="flex-1 min-w-[180px]"
              style={{ height: 28 }}
              placeholder="排除项（可选，逗号分隔，如 drafts,skip.md）"
              value={excludes}
              onChange={(e) => setExcludes(e.target.value)}
            />
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={create}>授权当前目录（只读）</Button>
          </div>
          <p className="kb-caption" style={{ marginTop: 6, marginBottom: 0 }}>开启 SOURCE_GRANTS 开关后，目录导入必须先有有效授权；撤销后检索/读取不再返回该目录来源。</p>
        </>
      )}
      {grants.map((grant) => (
        <div key={grant.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
          <Chip tone={grant.status === 'active' ? 'ok' : 'err'} style={{ fontSize: 11 }}>{grant.status === 'active' ? '有效' : '已撤销'}</Chip>
          <span className="kb-caption" style={{ wordBreak: 'break-all' }}>{grant.rootPath}</span>
          {grant.excludes?.length > 0 && <span className="kb-caption">排除：{grant.excludes.join('、')}</span>}
          <span className="kb-caption" style={{ marginLeft: 'auto' }}>{grant.status === 'active' ? shortTime(grant.createdAt) : `撤销于 ${shortTime(grant.revokedAt)}`}</span>
          {grant.status === 'active' && (
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 24, padding: '0 8px' }} onClick={() => revoke(grant)}>撤销</Button>
          )}
        </div>
      ))}
    </Card>
  );
};

export default SourceGrantsPanel;
