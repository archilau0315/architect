import React, { useEffect, useState } from 'react';
import { Plus, Trash2, UserRound } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Dialog from '../../ui/Dialog';
import IconButton from '../../ui/IconButton';
import Textarea from '../../ui/Textarea';
import TextField from '../../ui/TextField';
import { ScreenHeader } from './ScreenHeader';
import { useStudioUi } from '../ui/theme';
import { Agent, EmployeeContract, createAgent, deleteAgent, fetchAgents, fetchEmployees, updateAgent } from '../api/studioClient';

/** 屏幕内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '数字员工',
    desc: '每个角色绑定模型与职责；默认 6 个角色，可增删启停',
    newAgent: '新建员工',
    loading: '加载中…',
    onlyEnabled: '只看启用',
    contract: '阶段 D 契约：',
    tools: '工具：',
    skills: '技能：',
    followModel: '跟随当前模型',
    deleteAgent: '删除员工',
    save: '保存',
    nameLabel: '名称',
    namePlaceholder: '例如：甲方监理',
    roleLabel: '职责',
    rolePlaceholder: '例如：验收与风险检查',
    promptLabel: '系统提示词（可留空）',
    promptPlaceholder: '描述这个员工的工作方式与输出要求',
    loadFailed: '员工加载失败',
    updateFailed: '更新失败',
    deleteFailed: '删除失败',
    created: '员工已创建',
    createFailed: '创建失败'
  },
  en: {
    title: 'Members',
    desc: 'Every role binds a model and its responsibilities; 6 roles by default — add, remove, enable or disable anytime',
    newAgent: 'New member',
    loading: 'Loading…',
    onlyEnabled: 'Show enabled only',
    contract: 'Phase D contract: ',
    tools: 'Tools: ',
    skills: 'Skills: ',
    followModel: 'Uses current model',
    deleteAgent: 'Delete member',
    save: 'Save',
    nameLabel: 'Name',
    namePlaceholder: 'e.g. Client reviewer',
    roleLabel: 'Role',
    rolePlaceholder: 'e.g. Acceptance and risk review',
    promptLabel: 'System prompt (optional)',
    promptPlaceholder: 'Describe how this member works and what it should deliver',
    loadFailed: 'Failed to load members',
    updateFailed: 'Update failed',
    deleteFailed: 'Delete failed',
    created: 'Member created',
    createFailed: 'Create failed'
  }
};

const AgentsScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [agents, setAgents] = useState<Agent[]>([]);
  const [contracts, setContracts] = useState<EmployeeContract[]>([]);
  const [employeesEnabled, setEmployeesEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', role: '', prompt: '' });
  const [showDisabled, setShowDisabled] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [agentList, contractData] = await Promise.all([
        fetchAgents(),
        fetchEmployees().catch(() => ({ enabled: false, toolCatalog: [], employees: [] }))
      ]);
      setAgents(agentList);
      setContracts(contractData.employees);
      setEmployeesEnabled(contractData.enabled);
    } catch (err: any) {
      setError(err?.message || s.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggle = async (agent: Agent) => {
    setAgents((prev) => prev.map((item) => item.id === agent.id ? { ...item, enabled: !item.enabled } : item));
    try {
      await updateAgent(agent.id, { enabled: !agent.enabled });
    } catch (err: any) {
      onNotify?.(err?.message || s.updateFailed);
      load();
    }
  };

  const remove = async (agent: Agent) => {
    if (!window.confirm(zh ? `删除员工「${agent.name}」？` : `Delete member "${agent.name}"?`)) return;
    try {
      await deleteAgent(agent.id);
      load();
    } catch (err: any) {
      onNotify?.(err?.message || s.deleteFailed);
    }
  };

  const submit = async () => {
    try {
      await createAgent({ name: form.name, role: form.role, prompt: form.prompt });
      setOpen(false);
      setForm({ name: '', role: '', prompt: '' });
      onNotify?.(s.created);
      load();
    } catch (err: any) {
      onNotify?.(err?.message || s.createFailed);
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <ScreenHeader
        title={s.title}
        desc={s.desc}
        actions={
          <Button size="sm" icon={<Plus size={14} />} onClick={() => setOpen(true)}>
            {s.newAgent}
          </Button>
        }
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}
      {loading && <div className="kb-caption" style={{ padding: 12 }}>{s.loading}</div>}

      {agents.some((agent) => !agent.enabled) && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          <button
            type="button"
            className="kb-caption"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kb-text-3)' }}
            onClick={() => setShowDisabled((value) => !value)}
          >
            {showDisabled
              ? s.onlyEnabled
              : zh
                ? `显示已停用（${agents.filter((agent) => !agent.enabled).length}）`
                : `Show disabled (${agents.filter((agent) => !agent.enabled).length})`}
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
        {(showDisabled ? agents : agents.filter((agent) => agent.enabled)).map((agent) => (
          <Card key={agent.id} hover>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center',
                background: agent.enabled ? 'var(--kb-accent-soft)' : 'var(--kb-surface-2)',
                color: agent.enabled ? 'var(--kb-accent)' : 'var(--kb-text-3)'
              }}>
                <UserRound size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="kb-subtitle" style={{ fontSize: 14 }}>{agent.name}</div>
                <div className="kb-caption">{agent.role}</div>
              </div>
              <button
                role="switch"
                aria-checked={agent.enabled}
                aria-label={zh ? `${agent.name} 启停` : `Enable or disable ${agent.name}`}
                onClick={() => toggle(agent)}
                style={{
                  marginLeft: 'auto', width: 36, height: 20, borderRadius: 999, border: 0, cursor: 'pointer',
                  background: agent.enabled ? 'var(--kb-accent)' : 'var(--kb-surface-3)', position: 'relative'
                }}
              >
                <span style={{
                  position: 'absolute', top: 2, left: agent.enabled ? 18 : 2, width: 16, height: 16,
                  borderRadius: '50%', background: '#fff', transition: 'left 160ms'
                }} />
              </button>
            </div>

            <p className="kb-caption" style={{ margin: '10px 0 0', lineHeight: 1.55, minHeight: 32 }}>
              {agent.prompt.slice(0, 72)}{agent.prompt.length > 72 ? '…' : ''}
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {agent.capabilities.map((cap) => <Chip key={cap}>{cap}</Chip>)}
            </div>

            {employeesEnabled && contracts.filter((c) => c.agentKey === agent.key).map((c) => (
              <div key={c.key} style={{ marginTop: 8 }}>
                <div className="kb-caption" style={{ lineHeight: 1.5 }}>{s.contract}{c.description}</div>
                <div className="kb-caption" style={{ marginTop: 4 }}>{s.tools}{c.allowedTools.join(zh ? '、' : ', ')} · {s.skills}{c.allowedSkillRoles.join(zh ? '、' : ', ')}</div>
              </div>
            ))}

            <div style={{
              display: 'flex', alignItems: 'center', marginTop: 12, paddingTop: 10,
              borderTop: '1px solid var(--kb-line)', fontSize: 11, color: 'var(--kb-text-3)'
            }}>
              <span>{agent.model || s.followModel}</span>
              <IconButton
                className="ml-auto"
                style={{ width: 26, height: 26 }}
                label={s.deleteAgent}
                onClick={() => remove(agent)}
              >
                <Trash2 size={13} />
              </IconButton>
            </div>
          </Card>
        ))}
      </div>

      <Dialog open={open} title={s.newAgent} onClose={() => setOpen(false)} footer={<Button onClick={submit}>{s.save}</Button>}>
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField label={s.nameLabel} placeholder={s.namePlaceholder} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextField label={s.roleLabel} placeholder={s.rolePlaceholder} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
          <Textarea
            label={s.promptLabel}
            style={{ height: 110, padding: 10, resize: 'vertical', lineHeight: 1.6 }}
            placeholder={s.promptPlaceholder}
            value={form.prompt}
            onChange={(e) => setForm({ ...form, prompt: e.target.value })}
          />
        </div>
      </Dialog>
    </div>
  );
};

export default AgentsScreen;
