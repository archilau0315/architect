import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Select from '../../ui/Select';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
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

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '项目成员与权限',
    hint: 'owner 管理成员；审批需 owner/reviewer 且不能自审',
    loading: '加载中…',
    empty: '还没有成员。',
    remove: '移除',
    invite: '邀请成员',
    inviteEmailAria: '邀请邮箱',
    inviteEmailPlaceholder: '邀请已注册用户邮箱',
    inviteRoleAria: '邀请角色',
    userPrefix: '用户 ',
    roleAriaPrefix: '成员角色-',
    loadFailed: '成员加载失败',
    emailRequired: '请输入已注册用户的邮箱',
    invited: '已邀请成员',
    inviteFailed: '邀请失败',
    roleFailed: '修改角色失败',
    removed: '已移除成员',
    removeFailed: '移除失败',
    roleChanged: (name: string, role: string) => `已将 ${name} 改为 ${role}`,
    confirmRemove: (name: string) => `移除成员「${name}」？`
  },
  en: {
    title: 'Members & permissions',
    hint: 'Owners manage members; approvals need owner or reviewer, and self-review is blocked',
    loading: 'Loading…',
    empty: 'No members yet.',
    remove: 'Remove',
    invite: 'Invite',
    inviteEmailAria: 'Invite email',
    inviteEmailPlaceholder: 'Email of a registered user',
    inviteRoleAria: 'Invite role',
    userPrefix: 'User ',
    roleAriaPrefix: 'Member role-',
    loadFailed: 'Failed to load members',
    emailRequired: 'Enter the email of a registered user',
    invited: 'Member invited',
    inviteFailed: 'Invite failed',
    roleFailed: 'Could not change the role',
    removed: 'Member removed',
    removeFailed: 'Could not remove the member',
    roleChanged: (name: string, role: string) => `Changed ${name} to ${role}`,
    confirmRemove: (name: string) => `Remove member "${name}"?`
  }
};

/** RBAC-04 项目成员管理（仅在 STUDIO_V2_RBAC 开启时显示） */
const ProjectMembersPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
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
      onNotify?.(err?.message || s.loadFailed);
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
    if (!value) { onNotify?.(s.emailRequired); return; }
    setBusy(true);
    try {
      await addProjectMember(projectId, { email: value, role });
      onNotify?.(s.invited);
      setEmail('');
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.inviteFailed);
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (member: ProjectMember, nextRole: ProjectMember['role']) => {
    setBusy(true);
    try {
      await updateProjectMemberRole(projectId, member.userId, nextRole);
      onNotify?.(s.roleChanged(member.nickname || member.email || member.userId, nextRole));
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.roleFailed);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (member: ProjectMember) => {
    if (!window.confirm(s.confirmRemove(member.nickname || member.email || member.userId))) return;
    setBusy(true);
    try {
      await removeProjectMember(projectId, member.userId);
      onNotify?.(s.removed);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.removeFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        <Chip>{members.length}</Chip>
        <span className="kb-caption">{s.hint}</span>
      </div>
      {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}
      {!loading && members.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>{s.empty}</p>}
      {members.map((member) => (
        <div key={member.userId} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
          <Chip tone={ROLE_TONE[member.role] || 'neutral'} style={{ fontSize: 11 }}>{member.role}</Chip>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="kb-body" style={{ fontSize: 13 }}>{member.nickname || member.email || `${s.userPrefix}${member.userId}`}</div>
            <div className="kb-caption">{member.email || member.userId}</div>
          </div>
          <Select
            aria-label={`${s.roleAriaPrefix}${member.userId}`}
            style={{ height: 26, width: 100 }}
            value={member.role}
            disabled={busy}
            onChange={(e) => changeRole(member, e.target.value as ProjectMember['role'])}
          >
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
          <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => remove(member)}>{s.remove}</Button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', borderTop: '1px solid var(--kb-line)', paddingTop: 8 }}>
        <TextField
          className="flex-1 min-w-[180px]"
          aria-label={s.inviteEmailAria}
          style={{ height: 28 }}
          placeholder={s.inviteEmailPlaceholder}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Select aria-label={s.inviteRoleAria} style={{ height: 28, width: 100 }} value={role} onChange={(e) => setRole(e.target.value as ProjectMember['role'])}>
          {ROLES.filter((r) => r !== 'owner').map((r) => <option key={r} value={r}>{r}</option>)}
        </Select>
        <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={invite}>{s.invite}</Button>
      </div>
    </Card>
  );
};

export default ProjectMembersPanel;
