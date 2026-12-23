import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Select from '../../ui/Select';
import TextField from '../../ui/TextField';
import {
  ProjectMember,
  addProjectMember,
  fetchProjectMembers,
  fetchRbacStatus,
  removeProjectMember,
  updateProjectMemberRole
} from '../api/studioClient';

const ROLE_TONE: Record<string, 'ok' | 'accent' | 'warn' | 'neutral'> = {
  owner: 'ok', editor: 'accent', reviewer: 'warn', viewer: 'neutral'
};
const ROLES: ProjectMember['role'][] = ['owner', 'editor', 'reviewer', 'viewer'];

/** RBAC-04 项目成员管理（仅在 STUDIO_V2_RBAC 开启时显示） */
const ProjectMembersPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const [enabled, setEnabled] = useState(false);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ProjectMember['role']>('viewer');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const next = await fetchProjectMembers(projectId);
      setMembers(next);
    } catch (err: any) {
      onNotify?.(err?.message || '成员加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchRbacStatus()
      .then((on) => {
        if (!alive) return;
        setEnabled(on);
        if (on) return load();
        return undefined;
      })
      .catch(() => { if (alive) setEnabled(false); });
    return () => { alive = false; };
  }, [projectId]);

  if (!enabled) return null;

  const invite = async () => {
    const value = email.trim();
    if (!value) { onNotify?.('请输入已注册用户的邮箱'); return; }
    setBusy(true);
    try {
      await addProjectMember(projectId, { email: value, role });
      onNotify?.('已邀请成员');
      setEmail('');
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '邀请失败');
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (member: ProjectMember, nextRole: ProjectMember['role']) => {
    setBusy(true);
    try {
      await updateProjectMemberRole(projectId, member.userId, nextRole);
      onNotify?.(`已将 ${member.nickname || member.email || member.userId} 改为 ${nextRole}`);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '修改角色失败');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (member: ProjectMember) => {
    if (!window.confirm(`移除成员「${member.nickname || member.email || member.userId}」？`)) return;
    setBusy(true);
    try {
      await removeProjectMember(projectId, member.userId);
      onNotify?.('已移除成员');
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '移除失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">项目成员与权限</span>
        <Chip>{members.length}</Chip>
        <span className="kb-caption">owner 管理成员；审批需 owner/reviewer 且不能自审</span>
      </div>
      {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}
      {!loading && members.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>还没有成员。</p>}
      {members.map((member) => (
        <div key={member.userId} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
          <Chip tone={ROLE_TONE[member.role] || 'neutral'} style={{ fontSize: 11 }}>{member.role}</Chip>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="kb-body" style={{ fontSize: 13 }}>{member.nickname || member.email || `用户 ${member.userId}`}</div>
            <div className="kb-caption">{member.email || member.userId}</div>
          </div>
          <Select
            aria-label={`成员角色-${member.userId}`}
            style={{ height: 26, width: 100 }}
            value={member.role}
            disabled={busy}
            onChange={(e) => changeRole(member, e.target.value as ProjectMember['role'])}
          >
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
          <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => remove(member)}>移除</Button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', borderTop: '1px solid var(--kb-line)', paddingTop: 8 }}>
        <TextField
          className="flex-1 min-w-[180px]"
          aria-label="邀请邮箱"
          style={{ height: 28 }}
          placeholder="邀请已注册用户邮箱"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Select aria-label="邀请角色" style={{ height: 28, width: 100 }} value={role} onChange={(e) => setRole(e.target.value as ProjectMember['role'])}>
          {ROLES.filter((r) => r !== 'owner').map((r) => <option key={r} value={r}>{r}</option>)}
        </Select>
        <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={invite}>邀请成员</Button>
      </div>
    </Card>
  );
};

export default ProjectMembersPanel;
