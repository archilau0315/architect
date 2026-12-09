import React, { useState } from 'react';
import { Plus, UserRound } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { ScreenHeader } from './ScreenHeader';
import { agents as mockAgents } from './mock';

const AgentsScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
  const [list, setList] = useState(mockAgents);

  return (
    <div style={{ padding: 20 }}>
      <ScreenHeader
        title="数字员工"
        desc="每个角色绑定模型与知识域，各司其职；可随时启停"
        actions={
          <Button size="sm" icon={<Plus size={14} />} onClick={() => onNotify?.('新建员工：接入 P2 后可用')}>
            新建员工
          </Button>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
        {list.map((agent) => (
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
                onClick={() => setList((prev) => prev.map((a) => a.id === agent.id ? { ...a, enabled: !a.enabled } : a))}
                style={{
                  marginLeft: 'auto', width: 36, height: 20, borderRadius: 999, border: 0, cursor: 'pointer',
                  background: agent.enabled ? 'var(--kb-accent)' : 'var(--kb-surface-3)', position: 'relative', transition: 'background 180ms'
                }}
              >
                <span style={{
                  position: 'absolute', top: 2, left: agent.enabled ? 18 : 2, width: 16, height: 16, borderRadius: '50%',
                  background: '#fff', transition: 'left 180ms', boxShadow: '0 1px 2px rgba(0,0,0,.2)'
                }} />
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
              <Chip>{agent.model}</Chip>
              <Chip>{agent.scope}</Chip>
            </div>

            <div style={{
              display: 'flex', alignItems: 'center', marginTop: 12, paddingTop: 10,
              borderTop: '1px solid var(--kb-line)', fontSize: 11, color: 'var(--kb-text-3)'
            }}>
              <span>最近运行：{agent.lastRun}</span>
              <span style={{ marginLeft: 'auto' }} className="kb-num">{agent.runs} 次</span>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default AgentsScreen;
