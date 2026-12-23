import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Chip from '../../ui/Chip';
import IconButton from '../../ui/IconButton';
import Select from '../../ui/Select';
import TextField from '../../ui/TextField';
import {
  DirectionCandidate,
  TaskDependency,
  TaskFeedback,
  TaskRun,
  addTaskDependency,
  addTaskFeedback,
  cancelTaskRun,
  fetchDirections,
  listTaskDependencies,
  listTaskFeedback,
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
  projectId?: number | null;
  tasks: Array<{ id: number; title: string; seq?: number; status: string }>;
  onNotify?: (msg: string) => void;
}> = ({ taskId, projectId, tasks, onNotify }) => {
  const [open, setOpen] = useState(false);
  const [runs, setRuns] = useState<TaskRun[]>([]);
  const [deps, setDeps] = useState<TaskDependency[]>([]);
  const [directions, setDirections] = useState<DirectionCandidate[]>([]);
  const [directionId, setDirectionId] = useState('');
  const [feedbackList, setFeedbackList] = useState<TaskFeedback[]>([]);
  const [feedbackRunId, setFeedbackRunId] = useState<number | null>(null);
  const [feedbackVerdict, setFeedbackVerdict] = useState<'note' | 'approve' | 'reject'>('note');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [addId, setAddId] = useState('');

  const refresh = async () => {
    try {
      const [nextRuns, nextDeps, nextFeedback] = await Promise.all([listTaskRuns(taskId), listTaskDependencies(taskId), listTaskFeedback(taskId)]);
      setRuns(nextRuns);
      setDeps(nextDeps);
      setFeedbackList(nextFeedback);
    } catch (err: any) {
      onNotify?.(err?.message || '运行记录加载失败');
    }
  };

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBusy(true);
    Promise.all([listTaskRuns(taskId), listTaskDependencies(taskId), listTaskFeedback(taskId)])
      .then(([nextRuns, nextDeps, nextFeedback]) => {
        if (!alive) return;
        setRuns(nextRuns);
        setDeps(nextDeps);
        setFeedbackList(nextFeedback);
      })
      .catch((err) => onNotify?.(err?.message || '运行记录加载失败'))
      .finally(() => alive && setBusy(false));
    if (projectId) {
      fetchDirections(projectId)
        .then((state) => { if (alive) setDirections((state.directions || []).filter((d) => d.status !== 'rejected')); })
        .catch(() => {});
    }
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
                <IconButton
                  label="移除依赖"
                  disabled={busy}
                  onClick={() => run(() => removeTaskDependency(taskId, dep.taskId), '已移除依赖')}
                  style={{ fontSize: 12 }}
                >
                  ×
                </IconButton>
              </span>
            ))}
          </div>
          {candidates.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
              <Select style={{ height: 28, maxWidth: 260 }} value={addId} onChange={(e) => setAddId(e.target.value)}>
                <option value="">添加依赖任务…</option>
                {candidates.map((task) => (
                  <option key={task.id} value={task.id}>#{task.seq ?? task.id} {task.title}</option>
                ))}
              </Select>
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

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
            <span className="kb-caption">运行历史</span>
            <Select
              className="ml-auto"
              aria-label="方向分支"
              title="方向分支（不选则使用 G2 当前选定方向）"
              style={{ height: 26, maxWidth: 220 }}
              value={directionId}
              onChange={(e) => setDirectionId(e.target.value)}
            >
              <option value="">自动方向（G2 选定）</option>
              {directions.map((d) => <option key={d.id} value={d.id}>{d.title}（{d.status}）</option>)}
            </Select>
            <Button
              size="sm"
              variant="ghost"
              loading={busy}
              style={{ height: 24 }}
              onClick={() => run(() => startTaskRun(taskId, { directionId: directionId ? Number(directionId) : null }), '已发起新运行')}
            >
              发起新运行
            </Button>
          </div>
          {runs.length === 0 && <p className="kb-caption" style={{ margin: '4px 0 0' }}>还没有运行记录。</p>}
          {runs.map((item) => (
            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
              <span className="kb-caption">#{item.runNo}</span>
              <Chip tone={RUN_STATUS[item.status]?.tone || 'neutral'} style={{ fontSize: 11 }}>{RUN_STATUS[item.status]?.label || item.status}</Chip>
              {item.directionId && (
                <Chip tone="neutral" style={{ fontSize: 11 }}>方向：{directions.find((d) => d.id === item.directionId)?.title || `#${item.directionId}`}</Chip>
              )}
              {(item.provider || item.model) && <span className="kb-caption">{item.provider || '-'} / {item.model || '-'}</span>}
              {item.errorMessage && <span className="kb-caption" style={{ color: 'var(--kb-err, #b91c1c)' }}>{item.errorMessage}</span>}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                {item.status === 'succeeded' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    style={{ height: 24, padding: '0 8px' }}
                    onClick={() => {
                      setFeedbackRunId(feedbackRunId === item.id ? null : item.id);
                      setFeedbackVerdict('note');
                      setFeedbackComment('');
                    }}
                  >
                    反馈
                  </Button>
                )}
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
          {feedbackRunId !== null && (
            <div style={{ marginTop: 8, padding: 8, border: '1px solid var(--kb-line)', borderRadius: 8 }}>
              <div className="kb-caption" style={{ marginBottom: 4 }}>对运行 #{runs.find((r) => r.id === feedbackRunId)?.runNo || feedbackRunId} 反馈</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Select style={{ height: 26, maxWidth: 120 }} value={feedbackVerdict} onChange={(e) => setFeedbackVerdict(e.target.value as 'note' | 'approve' | 'reject')}>
                  <option value="note">备注</option>
                  <option value="approve">认可</option>
                  <option value="reject">退回</option>
                </Select>
                <TextField className="flex-1 min-w-[180px]" style={{ height: 26 }} placeholder="人工反馈（会写回任务）" value={feedbackComment} onChange={(e) => setFeedbackComment(e.target.value)} />
                <Button
                  size="sm"
                  variant="tonal"
                  loading={busy}
                  style={{ height: 26 }}
                  onClick={() => {
                    if (!feedbackComment.trim()) { onNotify?.('请填写反馈内容'); return; }
                    void run(async () => {
                      await addTaskFeedback(feedbackRunId, { verdict: feedbackVerdict, comment: feedbackComment });
                      setFeedbackRunId(null);
                      setFeedbackComment('');
                      setFeedbackVerdict('note');
                    }, '反馈已写入任务');
                  }}
                >
                  提交反馈
                </Button>
              </div>
            </div>
          )}
          {feedbackList.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <span className="kb-caption">最近反馈</span>
              {feedbackList.slice(0, 5).map((fb) => (
                <div key={fb.id} className="kb-caption" style={{ padding: '4px 0' }}>
                  {fb.verdict === 'approve' ? '认可' : fb.verdict === 'reject' ? '退回' : '备注'}
                  {fb.directionId ? ` · 方向 #${fb.directionId}` : ''}
                  {fb.comment ? ` · ${fb.comment}` : ''}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default TaskRunPanel;
