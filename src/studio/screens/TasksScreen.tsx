import React from 'react';
import { Plus, Play } from 'lucide-react';
import Button from '../../ui/Button';
import Chip from '../../ui/Chip';
import { ScreenHeader } from './ScreenHeader';
import { taskCards, taskColumns } from './mock';

const tagTone = (tag: string): 'accent' | 'ok' | 'warn' | 'neutral' => {
  if (tag === 'PPT') return 'accent';
  if (tag === '图片') return 'ok';
  if (tag === '视频') return 'warn';
  return 'neutral';
};

const TasksScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => (
  <div style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
    <ScreenHeader
      title="任务单"
      desc="拆解、分派、审核；执行前确认范围与预算"
      actions={
        <>
          <Button size="sm" variant="ghost" icon={<Play size={13} />} onClick={() => onNotify?.('批量执行：接入 P2 后可用')}>
            批量执行
          </Button>
          <Button size="sm" icon={<Plus size={14} />} onClick={() => onNotify?.('新建任务单：接入 P2 后可用')}>
            新建任务单
          </Button>
        </>
      }
    />

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(220px, 1fr))', gap: 12, flex: 1, minHeight: 0 }}>
      {taskColumns.map((col) => {
        const items = taskCards.filter((t) => t.status === col.id);
        return (
          <div key={col.id} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 4px 10px' }}>
              <span className="kb-label">{col.title}</span>
              <Chip>{items.length}</Chip>
            </div>
            <div style={{ display: 'grid', gap: 8, overflow: 'auto', paddingRight: 4 }}>
              {items.map((task) => (
                <div key={task.id} className="kb-card" style={{ padding: 12 }}>
                  <div className="kb-body" style={{ fontSize: 13, fontWeight: 500 }}>{task.title}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8 }}>
                    <Chip tone={tagTone(task.tag)}>{task.tag}</Chip>
                    <span
                      className="kb-caption"
                      style={{
                        marginLeft: 'auto',
                        maxWidth: '58%',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {task.agent}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', marginTop: 8, fontSize: 10.5, color: 'var(--kb-text-3)' }}>
                    <span>{task.cost}</span>
                  </div>
                </div>
              ))}
              {items.length === 0 && (
                <div style={{ border: '1px dashed var(--kb-line)', borderRadius: 12, padding: 16, textAlign: 'center' }}>
                  <span className="kb-caption">暂无任务</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  </div>
);

export default TasksScreen;
