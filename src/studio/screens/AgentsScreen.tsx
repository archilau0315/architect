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
import { Agent, EmployeeContract, createAgent, deleteAgent, fetchAgents, fetchEmployees, updateAgent } from '../api/studioClient';

const AgentsScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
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
      setError(err?.message || '员工加载失败');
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
      onNotify?.(err?.message || '更新失败');
      load();
    }
  };

  const remove = async (agent: Agent) => {
    if (!window.confirm(`删除员工「${agent.name}」？`)) return;
    try {
      await deleteAgent(agent.id);
      load();
    } catch (err: any) {
      onNotify?.(err?.message || '删除失败');
    }
  };

  const submit = async () => {
    try {
      await createAgent({ name: form.name, role: form.role, prompt: form.prompt });
      setOpen(false);
      setForm({ name: '', role: '', prompt: '' });
      onNotify?.('员工已创建');
      load();
    } catch (err: any) {
      onNotify?.(err?.message || '创建失败');
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <ScreenHeader
        title="数字员工"
        desc="每个角色绑定模型与职责；默认 6 个角色，可增删启停"
        actions={
          <Button size="sm" icon={<Plus size={14} />} onClick={() => setOpen(true)}>
            新建员工
          </Button>
        }
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}
      {loading && <div className="kb-caption" style={{ padding: 12 }}>加载中…</div>}

      {agents.some((agent) => !agent.enabled) && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          <button
            type="button"
            className="kb-caption"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kb-text-3)' }}
            onClick={() => setShowDisabled((value) => !value)}
          >
            {showDisabled ? '只看启用' : `显示已停用（${agents.filter((agent) => !agent.enabled).length}）`}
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
                aria-label={`${agent.name} 启停`}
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
                <div className="kb-caption" style={{ lineHeight: 1.5 }}>阶段 D 契约：{c.description}</div>
                <div className="kb-caption" style={{ marginTop: 4 }}>工具：{c.allowedTools.join('、')} · 技能：{c.allowedSkillRoles.join('、')}</div>
              </div>
            ))}

            <div style={{
              display: 'flex', alignItems: 'center', marginTop: 12, paddingTop: 10,
              borderTop: '1px solid var(--kb-line)', fontSize: 11, color: 'var(--kb-text-3)'
            }}>
              <span>{agent.model || '跟随当前模型'}</span>
              <IconButton
                className="ml-auto"
                style={{ width: 26, height: 26 }}
                label="删除员工"
                onClick={() => remove(agent)}
              >
                <Trash2 size={13} />
              </IconButton>
            </div>
          </Card>
        ))}
      </div>

      <Dialog open={open} title="新建员工" onClose={() => setOpen(false)} footer={<Button onClick={submit}>保存</Button>}>
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField label="名称" placeholder="例如：甲方监理" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextField label="职责" placeholder="例如：验收与风险检查" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
          <Textarea
            label="系统提示词（可留空）"
            style={{ height: 110, padding: 10, resize: 'vertical', lineHeight: 1.6 }}
            placeholder="描述这个员工的工作方式与输出要求"
            value={form.prompt}
            onChange={(e) => setForm({ ...form, prompt: e.target.value })}
          />
        </div>
      </Dialog>
    </div>
  );
};

export default AgentsScreen;
