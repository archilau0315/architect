import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
import { SourceGrant, createSourceGrant, fetchSourceGrants, revokeSourceGrant } from '../api/studioClient';

const shortTime = (value?: string | null) => (value ? String(value).replace('T', ' ').slice(0, 16) : '-');

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '目录只读授权',
    activeCount: '有效授权',
    loading: '加载中…',
    noRoot: '项目还没有关联本地目录；关联目录后可在此创建只读授权（C-01）。',
    rootLine: '授权目录：',
    readOnly: '（只读）',
    excludesPlaceholder: '排除项（可选，逗号分隔，如 drafts,skip.md）',
    grantCurrent: '授权当前目录（只读）',
    hint: '开启 SOURCE_GRANTS 开关后，目录导入必须先有有效授权；撤销后检索/读取不再返回该目录来源。',
    statusActive: '有效',
    statusRevoked: '已撤销',
    excludesPrefix: '排除：',
    revokedAt: '撤销于 ',
    revoke: '撤销',
    loadFailed: '目录授权加载失败',
    created: '已创建只读目录授权',
    createFailed: '创建授权失败',
    revoked: '已撤销目录授权',
    revokeFailed: '撤销失败',
    confirmRevoke: (path: string) => `撤销目录授权「${path}」？撤销后该目录来源将不再参与检索。`
  },
  en: {
    title: 'Read-only folder grants',
    activeCount: 'Active grants',
    loading: 'Loading…',
    noRoot: 'This project has no linked local folder yet. Link one to create read-only grants here (C-01).',
    rootLine: 'Granted folder: ',
    readOnly: ' (read-only)',
    excludesPlaceholder: 'Excludes (optional, comma separated, e.g. drafts,skip.md)',
    grantCurrent: 'Grant current folder (read-only)',
    hint: 'With SOURCE_GRANTS enabled, folder imports require an active grant; once revoked, search and reads no longer return content from that folder.',
    statusActive: 'Active',
    statusRevoked: 'Revoked',
    excludesPrefix: 'Excludes: ',
    revokedAt: 'Revoked ',
    revoke: 'Revoke',
    loadFailed: 'Failed to load folder grants',
    created: 'Read-only folder grant created',
    createFailed: 'Could not create the grant',
    revoked: 'Folder grant revoked',
    revokeFailed: 'Could not revoke the grant',
    confirmRevoke: (path: string) => `Revoke the folder grant "${path}"? Content from that folder will no longer be used for retrieval.`
  }
};

/** C-01：只读目录授权（项目当前目录），可撤销 */
const SourceGrantsPanel: React.FC<{ projectId: number; rootPath?: string | null; onNotify?: (msg: string) => void }> = ({ projectId, rootPath, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [grants, setGrants] = useState<SourceGrant[]>([]);
  const [excludes, setExcludes] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setGrants(await fetchSourceGrants(projectId));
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

  const create = async () => {
    setBusy(true);
    try {
      const list = excludes.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean);
      await createSourceGrant(projectId, { rootPath: rootPath || undefined, excludes: list });
      onNotify?.(s.created);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.createFailed);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (grant: SourceGrant) => {
    if (!window.confirm(s.confirmRevoke(grant.rootPath))) return;
    setBusy(true);
    try {
      await revokeSourceGrant(grant.id);
      onNotify?.(s.revoked);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.revokeFailed);
    } finally {
      setBusy(false);
    }
  };

  const active = grants.filter((g) => g.status === 'active');

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        <Chip tone={active.length > 0 ? 'ok' : 'neutral'} style={{ fontSize: 11 }}>{s.activeCount} {active.length}</Chip>
      </div>
      {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}
      {!loading && !rootPath && grants.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>{s.noRoot}</p>
      )}
      {!loading && rootPath && (
        <>
          <p className="kb-caption" style={{ margin: 0 }}>{s.rootLine}{rootPath}{s.readOnly}</p>
          <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <TextField
              className="flex-1 min-w-[180px]"
              style={{ height: 28 }}
              placeholder={s.excludesPlaceholder}
              value={excludes}
              onChange={(e) => setExcludes(e.target.value)}
            />
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={create}>{s.grantCurrent}</Button>
          </div>
          <p className="kb-caption" style={{ marginTop: 6, marginBottom: 0 }}>{s.hint}</p>
        </>
      )}
      {grants.map((grant) => (
        <div key={grant.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
          <Chip tone={grant.status === 'active' ? 'ok' : 'err'} style={{ fontSize: 11 }}>{grant.status === 'active' ? s.statusActive : s.statusRevoked}</Chip>
          <span className="kb-caption" style={{ wordBreak: 'break-all' }}>{grant.rootPath}</span>
          {grant.excludes?.length > 0 && <span className="kb-caption">{s.excludesPrefix}{grant.excludes.join(zh ? '、' : ', ')}</span>}
          <span className="kb-caption" style={{ marginLeft: 'auto' }}>{grant.status === 'active' ? shortTime(grant.createdAt) : `${s.revokedAt}${shortTime(grant.revokedAt)}`}</span>
          {grant.status === 'active' && (
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 24, padding: '0 8px' }} onClick={() => revoke(grant)}>{s.revoke}</Button>
          )}
        </div>
      ))}
    </Card>
  );
};

export default SourceGrantsPanel;
