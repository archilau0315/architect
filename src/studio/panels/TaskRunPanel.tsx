import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Chip from '../../ui/Chip';
import IconButton from '../../ui/IconButton';
import Select from '../../ui/Select';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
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

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    hideRuns: '收起运行记录',
    showRuns: '运行记录 / 依赖',
    dependencies: '依赖：',
    none: '无',
    removeDep: '移除依赖',
    depRemoved: '已移除依赖',
    addDepPlaceholder: '添加依赖任务…',
    add: '添加',
    depAdded: '已添加依赖',
    runHistory: '运行历史',
    direction: '方向分支',
    directionHint: '方向分支（不选则使用 G2 当前选定方向）',
    autoDirection: '自动方向（G2 选定）',
    newRun: '发起新运行',
    newRunStarted: '已发起新运行',
    noRuns: '还没有运行记录。',
    feedback: '反馈',
    cancel: '取消',
    retry: '重试',
    note: '备注',
    approve: '认可',
    reject: '退回',
    feedbackPlaceholder: '人工反馈（会写回任务）',
    needFeedback: '请填写反馈内容',
    feedbackSaved: '反馈已写入任务',
    submitFeedback: '提交反馈',
    recentFeedback: '最近反馈',
    loadFailed: '运行记录加载失败',
    actionFailed: '操作失败',
    stQueued: '排队中',
    stRunning: '执行中',
    stSucceeded: '成功',
    stFailed: '失败',
    stCancelled: '已取消',
    stBlocked: '阻塞',
    stDone: '已完成',
    stReview: '待审核',
    stTodo: '待开始'
  },
  en: {
    hideRuns: 'Hide run history',
    showRuns: 'Run history / Dependencies',
    dependencies: 'Dependencies:',
    none: 'None',
    removeDep: 'Remove dependency',
    depRemoved: 'Dependency removed',
    addDepPlaceholder: 'Add a dependency…',
    add: 'Add',
    depAdded: 'Dependency added',
    runHistory: 'Run history',
    direction: 'Direction',
    directionHint: 'Direction (defaults to the one selected in G2)',
    autoDirection: 'Auto (selected in G2)',
    newRun: 'New run',
    newRunStarted: 'New run started',
    noRuns: 'No runs yet.',
    feedback: 'Feedback',
    cancel: 'Cancel',
    retry: 'Retry',
    note: 'Note',
    approve: 'Approved',
    reject: 'Rejected',
    feedbackPlaceholder: 'Reviewer feedback (saved to the task)',
    needFeedback: 'Enter your feedback',
    feedbackSaved: 'Feedback saved to the task',
    submitFeedback: 'Submit feedback',
    recentFeedback: 'Recent feedback',
    loadFailed: 'Could not load run history',
    actionFailed: 'Something went wrong',
    stQueued: 'Queued',
    stRunning: 'Running',
    stSucceeded: 'Succeeded',
    stFailed: 'Failed',
    stCancelled: 'Cancelled',
    stBlocked: 'Blocked',
    stDone: 'Done',
    stReview: 'In review',
    stTodo: 'Not started'
  }
};

const RUN_STATUS: Record<string, { tone: 'neutral' | 'accent' | 'ok' | 'warn' | 'err' }> = {
  queued: { tone: 'neutral' },
  running: { tone: 'accent' },
  succeeded: { tone: 'ok' },
  failed: { tone: 'err' },
  cancelled: { tone: 'warn' },
  blocked: { tone: 'warn' }
};

/** 运行/任务状态 → 文案表键名 */
const STATUS_KEY: Record<string, keyof typeof TEXT.zh> = {
  queued: 'stQueued',
  running: 'stRunning',
  succeeded: 'stSucceeded',
  failed: 'stFailed',
  cancelled: 'stCancelled',
  blocked: 'stBlocked',
  done: 'stDone',
  review: 'stReview',
  todo: 'stTodo'
};

/** 任务详情内：运行历史、重试/取消、依赖编辑（B-04） */
const TaskRunPanel: React.FC<{
  taskId: number;
  projectId?: number | null;
  tasks: Array<{ id: number; title: string; seq?: number; status: string }>;
  onNotify?: (msg: string) => void;
}> = ({ taskId, projectId, tasks, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const statusLabel = (status: string) => {
    const key = STATUS_KEY[status];
    return key ? s[key] : status;
  };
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
      onNotify?.(err?.message || s.loadFailed);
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
      .catch((err) => onNotify?.(err?.message || s.loadFailed))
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
      onNotify?.(err?.message || s.actionFailed);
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
          {open ? s.hideRuns : s.showRuns}
        </Button>
        {!open && deps.length > 0 && <span className="kb-caption">{zh ? `依赖 ${deps.length}` : `Dependencies ${deps.length}`}</span>}
        {!open && runs[0] && <Chip tone={RUN_STATUS[runs[0].status]?.tone || 'neutral'} style={{ fontSize: 11 }}>{statusLabel(runs[0].status)}</Chip>}
      </div>

      {open && (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="kb-caption">{s.dependencies}</span>
            {deps.length === 0 && <span className="kb-caption">{s.none}</span>}
            {deps.map((dep) => (
              <span key={dep.taskId} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Chip tone={dep.status === 'done' ? 'ok' : 'warn'} style={{ fontSize: 11 }}>
                  #{dep.taskId} {dep.title}{zh ? `（${statusLabel(dep.status)}）` : ` (${statusLabel(dep.status)})`}
                </Chip>
                <IconButton
                  label={s.removeDep}
                  disabled={busy}
                  onClick={() => run(() => removeTaskDependency(taskId, dep.taskId), s.depRemoved)}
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
                <option value="">{s.addDepPlaceholder}</option>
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
                  void run(() => addTaskDependency(taskId, target), s.depAdded);
                }}
              >
                {s.add}
              </Button>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
            <span className="kb-caption">{s.runHistory}</span>
            <Select
              className="ml-auto"
              aria-label={s.direction}
              title={s.directionHint}
              style={{ height: 26, maxWidth: 220 }}
              value={directionId}
              onChange={(e) => setDirectionId(e.target.value)}
            >
              <option value="">{s.autoDirection}</option>
              {directions.map((d) => <option key={d.id} value={d.id}>{zh ? `${d.title}（${d.status}）` : `${d.title} (${d.status})`}</option>)}
            </Select>
            <Button
              size="sm"
              variant="ghost"
              loading={busy}
              style={{ height: 24 }}
              onClick={() => run(() => startTaskRun(taskId, { directionId: directionId ? Number(directionId) : null }), s.newRunStarted)}
            >
              {s.newRun}
            </Button>
          </div>
          {runs.length === 0 && <p className="kb-caption" style={{ margin: '4px 0 0' }}>{s.noRuns}</p>}
          {runs.map((item) => (
            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
              <span className="kb-caption">#{item.runNo}</span>
              <Chip tone={RUN_STATUS[item.status]?.tone || 'neutral'} style={{ fontSize: 11 }}>{statusLabel(item.status)}</Chip>
              {item.directionId && (
                <Chip tone="neutral" style={{ fontSize: 11 }}>
                  {zh
                    ? `方向：${directions.find((d) => d.id === item.directionId)?.title || `#${item.directionId}`}`
                    : `Direction: ${directions.find((d) => d.id === item.directionId)?.title || `#${item.directionId}`}`}
                </Chip>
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
                    {s.feedback}
                  </Button>
                )}
                {['queued', 'running'].includes(item.status) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busy}
                    style={{ height: 24, padding: '0 8px' }}
                    onClick={() => run(() => cancelTaskRun(item.id), zh ? `运行 #${item.runNo} 已取消` : `Run #${item.runNo} cancelled`)}
                  >
                    {s.cancel}
                  </Button>
                )}
                {['failed', 'cancelled', 'blocked'].includes(item.status) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busy}
                    style={{ height: 24, padding: '0 8px' }}
                    onClick={() => run(() => retryTaskRun(item.id), zh ? `已基于 #${item.runNo} 重试为新运行` : `Retried as a new run from #${item.runNo}`)}
                  >
                    {s.retry}
                  </Button>
                )}
              </span>
            </div>
          ))}
          {feedbackRunId !== null && (
            <div style={{ marginTop: 8, padding: 8, border: '1px solid var(--kb-line)', borderRadius: 8 }}>
              <div className="kb-caption" style={{ marginBottom: 4 }}>
                {zh
                  ? `对运行 #${runs.find((r) => r.id === feedbackRunId)?.runNo || feedbackRunId} 反馈`
                  : `Feedback on run #${runs.find((r) => r.id === feedbackRunId)?.runNo || feedbackRunId}`}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Select style={{ height: 26, maxWidth: 120 }} value={feedbackVerdict} onChange={(e) => setFeedbackVerdict(e.target.value as 'note' | 'approve' | 'reject')}>
                  <option value="note">{s.note}</option>
                  <option value="approve">{s.approve}</option>
                  <option value="reject">{s.reject}</option>
                </Select>
                <TextField className="flex-1 min-w-[180px]" style={{ height: 26 }} placeholder={s.feedbackPlaceholder} value={feedbackComment} onChange={(e) => setFeedbackComment(e.target.value)} />
                <Button
                  size="sm"
                  variant="tonal"
                  loading={busy}
                  style={{ height: 26 }}
                  onClick={() => {
                    if (!feedbackComment.trim()) { onNotify?.(s.needFeedback); return; }
                    void run(async () => {
                      await addTaskFeedback(feedbackRunId, { verdict: feedbackVerdict, comment: feedbackComment });
                      setFeedbackRunId(null);
                      setFeedbackComment('');
                      setFeedbackVerdict('note');
                    }, s.feedbackSaved);
                  }}
                >
                  {s.submitFeedback}
                </Button>
              </div>
            </div>
          )}
          {feedbackList.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <span className="kb-caption">{s.recentFeedback}</span>
              {feedbackList.slice(0, 5).map((fb) => (
                <div key={fb.id} className="kb-caption" style={{ padding: '4px 0' }}>
                  {fb.verdict === 'approve' ? s.approve : fb.verdict === 'reject' ? s.reject : s.note}
                  {fb.directionId ? (zh ? ` · 方向 #${fb.directionId}` : ` · Direction #${fb.directionId}`) : ''}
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
