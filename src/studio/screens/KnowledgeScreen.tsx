import React, { useState } from 'react';
import { FileText, GitBranch, FolderOpen, Upload } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { ScreenHeader } from './ScreenHeader';
import { knowledgeSkills, knowledgeSources } from './mock';

const kindIcon = (kind: string) => {
  if (kind === 'Git') return <GitBranch size={15} />;
  if (kind === '目录') return <FolderOpen size={15} />;
  return <FileText size={15} />;
};

const statusChip = (status: string) => {
  if (status === 'ready') return <Chip tone="ok" dot>已就绪</Chip>;
  if (status === 'parsing') return <Chip tone="warn" dot>解析中</Chip>;
  return <Chip tone="err" dot>失败</Chip>;
};

const KnowledgeScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
  const [activeId, setActiveId] = useState(knowledgeSources[0].id);
  const [skills, setSkills] = useState(knowledgeSkills);
  const active = knowledgeSources.find((s) => s.id === activeId) || knowledgeSources[0];

  return (
    <div style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <ScreenHeader
        title="知识库"
        desc="接入你自己的项目资料，沉淀成可检索的知识与可开关的技能"
        actions={
          <Button size="sm" icon={<Upload size={14} />} onClick={() => onNotify?.('导入入口已就绪，接入解析服务后可用')}>
            导入资料
          </Button>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: '340px 1fr', gap: 16, minHeight: 0, flex: 1 }}>
        <Card style={{ padding: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid var(--kb-line)' }}>
            <span className="kb-label">资料</span>
            <Chip>{knowledgeSources.length}</Chip>
          </div>
          <div style={{ overflow: 'auto', padding: 6 }}>
            {knowledgeSources.map((s) => (
              <button
                key={s.id}
                onClick={() => setActiveId(s.id)}
                className={`kb-row${s.id === activeId ? ' kb-row--active' : ''}`}
                style={{ height: 'auto', padding: '10px 10px', alignItems: 'flex-start' }}
              >
                <span style={{ color: 'var(--kb-text-3)', marginTop: 2 }}>{kindIcon(s.kind)}</span>
                <span style={{ minWidth: 0, flex: 1, display: 'grid', gap: 4 }}>
                  <span className="kb-body" style={{ fontSize: 13, color: 'inherit', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.name}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="kb-caption">{s.kind} · {s.chunks} 片段</span>
                    <span style={{ marginLeft: 'auto' }}>{statusChip(s.status)}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Card>

        <div style={{ overflow: 'auto', display: 'grid', gap: 12, alignContent: 'start' }}>
          <Card>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <h3 className="kb-subtitle" style={{ margin: 0, fontSize: 15 }}>{active.name}</h3>
                <p className="kb-caption" style={{ marginTop: 4 }}>{active.kind} · {active.chunks} 个片段 · 更新于 {active.updatedAt}</p>
              </div>
              <div style={{ marginLeft: 'auto' }}>{statusChip(active.status)}</div>
            </div>
            <p className="kb-body" style={{ marginTop: 12, marginBottom: 0, fontSize: 13, color: 'var(--kb-text-2)' }}>
              已提取品牌定位、材料偏好与三条硬性约束；生成提案时会自动引用，并在交付物中标注出处。
            </p>
          </Card>

          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span className="kb-label">关键片段</span>
              <Chip>3</Chip>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {[
                '“克制的材料，才留得住天气。”——品牌手册 P12',
                '主色不超过两种，禁用高饱和渐变色——设计条件 §2.1',
                '每页提案不超过 28 字标题——往期评审意见'
              ].map((text) => (
                <div key={text} style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--kb-surface-2)', fontSize: 12.5, lineHeight: 1.6, color: 'var(--kb-text-2)' }}>
                  {text}
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span className="kb-label">技能</span>
              <span className="kb-caption">关闭后不再注入生成上下文</span>
            </div>
            {skills.map((skill) => (
              <div key={skill.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid var(--kb-line)' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="kb-body" style={{ fontSize: 13 }}>{skill.name}</div>
                  <div className="kb-caption">{skill.kind}</div>
                </div>
                <button
                  role="switch"
                  aria-checked={skill.enabled}
                  onClick={() => setSkills((prev) => prev.map((s) => s.id === skill.id ? { ...s, enabled: !s.enabled } : s))}
                  style={{
                    marginLeft: 'auto', width: 36, height: 20, borderRadius: 999, border: 0, cursor: 'pointer',
                    background: skill.enabled ? 'var(--kb-accent)' : 'var(--kb-surface-3)', position: 'relative', transition: 'background 180ms'
                  }}
                >
                  <span style={{
                    position: 'absolute', top: 2, left: skill.enabled ? 18 : 2, width: 16, height: 16, borderRadius: '50%',
                    background: '#fff', transition: 'left 180ms', boxShadow: '0 1px 2px rgba(0,0,0,.2)'
                  }} />
                </button>
              </div>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
};

export default KnowledgeScreen;
