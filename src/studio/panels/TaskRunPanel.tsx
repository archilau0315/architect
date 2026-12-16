import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Chip from '../../ui/Chip';
import {
  TaskDependency,
  TaskRun,
  addTaskDependency,
  cancelTaskRun,
  listTaskDependencies,
  listTaskRuns,
  removeTaskDependency,
  retryTaskRun,
  startTaskRun
} from '../api/studioClient';

const RUN_STATUS: Record<string, { label: string; tone: 'neutral' | 'accent' | 'ok' | 'warn' | 'err' }> = {
  queued: { label: '排队中', tone: 'neutral' },
  running: { label: '执行中', tone: 'accent' },
  succeeded: { label: '成功', tone: 'ok' },
  failed: { label: '失败', tone: 'err' },
  cancelled: { label: '已取消', tone: 'warn' },
  blocked: { label: '阻塞', tone: 'warn' }
};

const STALE_TEXT: Record<string, string> = { done: '已完成', review: '待审核', running: '执行中', todo: '待开始', failed: '失败', cancelled: '已取消', blocked: '阻塞' };

/** 任务详情内：运行历史、重试/取消、依赖编辑（B-04） */
const TaskRunPanel: React.FC<{
  taskId: number;
  tasks: Array<{ id: number; title: string; seq?: number; status: string }>;
  onNotify?: (msg: string) => void;
}> = ({ taskId, tasks, onNotify }) => {
  const [open, setOpen] = useState(false);
  const [runs, setRuns] = useState<TaskRun[]>([]);
  const [deps, setDeps] = useState<TaskDependency[]>([]);
  const [busy, setBusy] = useState(false);
  const [addId, setAddId] = useState('');

  const refresh = async () => {
    try {
      const [nextRuns, nextDeps] = await Promise.all([listTaskRuns(taskId), listTaskDependencies(taskId)]);
      setRuns(nextRuns);
      setDeps(nextDeps);
    } catch (err: any) {
      onNotify?.(err?.message || '运行记录加载失败');
    }
  };

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBusy(true);
    Promise.all([listTaskRuns(taskId), listTaskDependencies(taskId)])
      .then(([nextRuns, nextDeps]) => {
        if (!alive) return;
        setRuns(nextRuns);
        setDeps(nextDeps);
      })
      .catch((err) => onNotify?.(err?.message || '运行记录加载失败'))
      .finally(() => alive && setBusy(false));
    const timer = setInterval(() => {
      if (alive) void refresh();
    }, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [open, taskId]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      await refresh();
      onNotify?.(done);
    } catch (err: any) {
      onNotify?.(err?.message || '操作失败');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const candidates = tasks.filter((t) => t.id !== taskId && !deps.some((d) => d.taskId === t.id));

  return (
    <div style={{ marginTop: 8, borderTop: '1px solid var(--kb-line)', paddingTop: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Button size="sm" variant="ghost" style={{ height: 26, padding: '0 8px' }} onClick={() => setOpen((v) => !v)}>
          {open ? '收起运行记录' : '运行记录 / 依赖'}
        </Button>
        {!open && deps.length > 0 && <span className="kb-caption">依赖 {deps.length}</span>}
        {!open && runs[0] && <Chip tone={RUN_STATUS[runs[0].status]?.tone || 'neutral'} style={{ fontSize: 11 }}>{RUN_STATUS[runs[0].status]?.label || runs[0].status}</Chip>}
      </div>

      {open && (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="kb-caption">依赖：</span>
            {deps.length === 0 && <span className="kb-caption">无</span>}
            {deps.map((dep) => (
              <span key={dep.taskId} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Chip tone={dep.status === 'done' ? 'ok' : 'warn'} style={{ fontSize: 11 }}>
                  #{dep.taskId} {dep.title}（{STALE_TEXT[dep.status] || dep.status}）
                </Chip>
                <button
                  className="kb-icon-btn"
                  title="移除依赖"
                  disabled={busy}
                  onClick={() => run(() => removeTaskDependency(taskId, dep.taskId), '已移除依赖')}
                  style={{ fontSize: 12 }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          {candidates.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
              <select className="kb-input" style={{ height: 28, maxWidth: 260 }} value={addId} onChange={(e) => setAddId(e.target.value)}>
                <option value="">添加依赖任务…</option>
                {candidates.map((task) => (
                  <option key={task.id} value={task.id}>#{task.seq ?? task.id} {task.title}</option>
                ))}
              </select>
              <Button
                size="sm"
                variant="ghost"
                loading={busy}
                disabled={!addId}
                style={{ height: 26 }}
                onClick={() => {
                  const target = Number(addId);
                  if (!target) return;
                  setAddId('');
                  void run(() => addTaskDependency(taskId, target), '已添加依赖');
                }}
              >
                添加
              </Button>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10 }}>
            <span className="kb-caption">运行历史</span>
            <Button
              size="sm"
              variant="ghost"
              loading={busy}
              style={{ height: 24, marginLeft: 'auto' }}
              onClick={() => run(() => startTaskRun(taskId), '已发起新运行')}
            >
              发起新运行
            </Button>
          </div>
          {runs.length === 0 && <p className="kb-caption" style={{ margin: '4px 0 0' }}>还没有运行记录。</p>}
          {runs.map((item) => (
            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
              <span className="kb-caption">#{item.runNo}</span>
              <Chip tone={RUN_STATUS[item.status]?.tone || 'neutral'} style={{ fontSize: 11 }}>{RUN_STATUS[item.status]?.label || item.status}</Chip>
              {(item.provider || item.model) && <span className="kb-caption">{item.provider || '-'} / {item.model || '-'}</span>}
              {item.errorMessage && <span className="kb-caption" style={{ color: 'var(--kb-err, #b91c1c)' }}>{item.errorMessage}</span>}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                {['queued', 'running'].includes(item.status) && (
                  <Button size="sm" variant="ghost" loading={busy} style={{ height: 24, padding: '0 8px' }} onClick={() => run(() => cancelTaskRun(item.id), `运行 #${item.runNo} 已取消`)}>
                    取消
                  </Button>
                )}
                {['failed', 'cancelled', 'blocked'].includes(item.status) && (
                  <Button size="sm" variant="ghost" loading={busy} style={{ height: 24, padding: '0 8px' }} onClick={() => run(() => retryTaskRun(item.id), `已基于 #${item.runNo} 重试为新运行`)}>
                    重试
                  </Button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TaskRunPanel;
