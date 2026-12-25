import React, { useEffect, useState } from 'react';
import { Check, Plus, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Dialog from '../../ui/Dialog';
import Select from '../../ui/Select';
import Textarea from '../../ui/Textarea';
import TextField from '../../ui/TextField';
import { ScreenHeader } from './ScreenHeader';
import TaskRunPanel from '../panels/TaskRunPanel';
import { useStudioUi } from '../ui/theme';
import { TEXT } from './tasksText';
import {
  BriefDetail,
  BriefItem,
  BriefSummary,
  createBrief,
  fetchBrief,
  fetchBriefs,
  planBrief,
  runBriefItem,
  createItemDeliverable,
  updateBriefItem,
  fetchAgents,
  fetchEmployees,
  listJobs,
  cancelJob,
  retryJob,
  proposeDirection,
  decideDirection,
  runBriefAll,
  StudioJob,
  describeJobError,
  describeError
} from '../api/studioClient';

/** 任务单状态 → 文案 */
const STATUS_LABEL: { zh: Record<string, string>; en: Record<string, string> } = {
  zh: {
    draft: '草稿',
    planned: '已拆解',
    running: '执行中',
    review: '待审核',
    done: '完成',
    cancelled: '已取消'
  },
  en: {
    draft: 'Draft',
    planned: 'Planned',
    running: 'Running',
    review: 'In review',
    done: 'Done',
    cancelled: 'Cancelled'
  }
};

/** 运行队列状态 → 文案 */
const JOB_STATUS: { zh: Record<string, string>; en: Record<string, string> } = {
  zh: { queued: '排队', running: '执行中', succeeded: '完成', failed: '失败', cancelled: '已取消' },
  en: { queued: 'Queued', running: 'Running', succeeded: 'Done', failed: 'Failed', cancelled: 'Cancelled' }
};

/** 看板列 → 文案 */
const COLUMN_LABEL: { zh: Record<string, string>; en: Record<string, string> } = {
  zh: { todo: '待开始', running: '进行中', review: '待审核', done: '已完成' },
  en: { todo: 'To do', running: 'In progress', review: 'In review', done: 'Done' }
};

const COLUMNS: Array<{ id: BriefItem['status'] }> = [
  { id: 'todo' },
  { id: 'running' },
  { id: 'review' },
  { id: 'done' }
];

const TasksScreen: React.FC<{ onNotify?: (msg: string) => void; projectId?: number | null; focusBriefId?: number | null; focusTaskId?: number | null; focusNonce?: number }> = ({ onNotify, projectId, focusBriefId, focusTaskId, focusNonce }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [briefs, setBriefs] = useState<BriefSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<BriefDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', industry: '', rawInput: '' });
  const [planning, setPlanning] = useState(false);
  const [outputItem, setOutputItem] = useState<BriefItem | null>(null);
  const [genItem, setGenItem] = useState<number | null>(null);
  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [directionBusy, setDirectionBusy] = useState(false);
  const [runningAll, setRunningAll] = useState(false);
  const [employeeAgents, setEmployeeAgents] = useState<Array<{ id: number; key: string; name: string; employeeName: string }>>([]);

  const proposeDir = async () => {
    if (!selectedId) return;
    setDirectionBusy(true);
    try {
      await proposeDirection(selectedId);
      setDetail(await fetchBrief(selectedId));
      onNotify?.(s.dirProposedNotice);
    } catch (err: any) {
      onNotify?.(describeError(err));
    } finally {
      setDirectionBusy(false);
    }
  };

  const decideDir = async (approve: boolean) => {
    if (!selectedId) return;
    setDirectionBusy(true);
    try {
      await decideDirection(selectedId, approve ? 'approved' : 'rejected');
      setDetail(await fetchBrief(selectedId));
      onNotify?.(approve ? s.dirApprovedNotice : s.dirRejectedNotice);
    } catch (err: any) {
      onNotify?.(describeError(err));
    } finally {
      setDirectionBusy(false);
    }
  };

  const runAll = async () => {
    if (!selectedId) return;
    setRunningAll(true);
    try {
      const result = await runBriefAll(selectedId);
      const failed = result.results.filter((r) => r.status !== 'done' && r.status !== 'succeeded');
      onNotify?.(failed.length
        ? (zh ? `执行完成，${failed.length} 项未成功` : `Run finished, ${failed.length} item(s) did not succeed`)
        : s.allDone);
      setDetail(await fetchBrief(selectedId));
    } catch (err: any) {
      onNotify?.(describeError(err));
    } finally {
      setRunningAll(false);
    }
  };

  const loadJobs = async () => {
    try {
      setJobs(await listJobs(10));
    } catch {
      /* 队列加载失败不打断页面 */
    }
  };

  useEffect(() => {
    loadJobs();
  }, []);

  useEffect(() => {
    Promise.all([fetchAgents(), fetchEmployees()])
      .then(([agents, contractData]) => {
        const contracts = new Map((contractData.employees || []).map((c) => [c.agentKey, c.name]));
        setEmployeeAgents((agents || [])
          .filter((agent) => contracts.has(agent.key))
          .map((agent) => ({ id: agent.id, key: agent.key, name: agent.name, employeeName: contracts.get(agent.key) || agent.name })));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const active = jobs.some((job) => job.status === 'queued' || job.status === 'running');
    if (!active) return;
    const timer = setInterval(loadJobs, 4000);
    return () => clearInterval(timer);
  }, [jobs]);

  const stopJob = async (job: StudioJob) => {
    try {
      await cancelJob(job.jobId);
      onNotify?.(s.cancelRequested);
      loadJobs();
    } catch (err: any) {
      onNotify?.(describeError(err));
    }
  };

  const againJob = async (job: StudioJob) => {
    try {
      await retryJob(job.jobId);
      onNotify?.(s.resubmitted);
      loadJobs();
    } catch (err: any) {
      onNotify?.(describeError(err));
    }
  };

  // 有执行中的任务项时每 4 秒同步一次（后端会顺带把任务结果回填）
  useEffect(() => {
    if (!selectedId || !detail?.items.some((item) => item.status === 'running')) return;
    const timer = setInterval(async () => {
      try {
        setDetail(await fetchBrief(selectedId));
      } catch {
        /* 忽略轮询失败 */
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [selectedId, detail]);

  const loadBriefs = async (preferId?: number) => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchBriefs();
      setBriefs(list);
      const nextId = preferId || (selectedId && list.some((b) => b.id === selectedId) ? selectedId : list[0]?.id) || null;
      setSelectedId(nextId);
      if (nextId) setDetail(await fetchBrief(nextId));
      else setDetail(null);
    } catch (err: any) {
      setError(err?.message || s.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBriefs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!focusBriefId) return;
    void loadBriefs(focusBriefId);
    if (!focusTaskId) return;
    const timer = setTimeout(() => {
      document.getElementById(`task-item-${focusTaskId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce]);

  const select = async (id: number) => {
    setSelectedId(id);
    try {
      setDetail(await fetchBrief(id));
    } catch (err: any) {
      onNotify?.(err?.message || s.readFailed);
    }
  };

  const submit = async () => {
    try {
      const { id } = await createBrief({
        title: form.title,
        industry: form.industry,
        rawInput: form.rawInput,
        projectId: projectId || undefined
      });
      setOpen(false);
      setForm({ title: '', industry: '', rawInput: '' });
      onNotify?.(s.briefCreated);
      await loadBriefs(id);
    } catch (err: any) {
      onNotify?.(err?.message || s.createFailed);
    }
  };

  const plan = async () => {
    if (!selectedId) return;
    setPlanning(true);
    try {
      const result = await planBrief(selectedId);
      setDetail(result);
      onNotify?.(result.planSource === 'ai'
        ? (zh ? `AI 拆解 ${result.items.length} 项` : `AI broke it down into ${result.items.length} items`)
        : (zh ? `已用模板拆解 ${result.items.length} 项` : `Template broke it down into ${result.items.length} items`));
      await loadBriefs(selectedId);
    } catch (err: any) {
      onNotify?.(err?.message || s.planFailed);
    } finally {
      setPlanning(false);
    }
  };

  const move = async (item: BriefItem, patch: { status?: string; reviewStatus?: string; agentId?: number | null }) => {
    try {
      await updateBriefItem(item.id, patch);
      if (selectedId) {
        setDetail(await fetchBrief(selectedId));
        setBriefs((prev) => prev.map((b) => b.id === selectedId
          ? { ...b, doneCount: Math.max(0, b.doneCount + (patch.status === 'done' ? 1 : 0)) }
          : b));
      }
    } catch (err: any) {
      onNotify?.(err?.message || s.updateFailed);
    }
  };

  const makeDeliverable = async (item: BriefItem, type: 'pptx' | 'html') => {
    setGenItem(item.id);
    try {
      const result = await createItemDeliverable(item.id, type);
      onNotify?.(zh ? `已生成 ${type.toUpperCase()} · v${result.version}` : `Generated ${type.toUpperCase()} · v${result.version}`);
    } catch (err: any) {
      onNotify?.(err?.message || s.genFailed);
    } finally {
      setGenItem(null);
    }
  };

  const start = async (item: BriefItem) => {
    try {
      await runBriefItem(item.id);
      if (selectedId) setDetail(await fetchBrief(selectedId));
      onNotify?.(s.submitted);
    } catch (err: any) {
      onNotify?.(describeError(err));
    }
  };

  const renderItem = (item: BriefItem) => (
    <div key={item.id} id={`task-item-${item.id}`} className="kb-card" style={{ padding: 12 }}>
      <div className="kb-body" style={{ fontSize: 13, fontWeight: 500 }}>{item.seq}. {item.title}</div>
      <p className="kb-caption" style={{ margin: '6px 0 0', lineHeight: 1.55 }}>{item.instruction}</p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8 }}>
        <Chip>{item.kind}</Chip>
        <Select
          className="ml-auto"
          aria-label={s.assign}
          title={s.assign}
          style={{ height: 26, maxWidth: 170 }}
          value={item.agentId || ''}
          onChange={(e) => move(item, { agentId: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">{s.unassigned}</option>
          {employeeAgents.map((agent) => (
            <option key={agent.id} value={agent.id}>{zh ? `${agent.name}（${agent.employeeName}）` : `${agent.name} (${agent.employeeName})`}</option>
          ))}
        </Select>
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        {item.status === 'todo' && (
          <Button size="sm" variant="tonal" style={{ height: 28, padding: '0 10px' }} icon={<Sparkles size={12} />} onClick={() => start(item)}>{s.startBtn}</Button>
        )}
        {item.status === 'running' && (
          <Button size="sm" variant="tonal" style={{ height: 28, padding: '0 10px' }} icon={<Send size={12} />} onClick={() => move(item, { status: 'review' })}>{s.submitReview}</Button>
        )}
        {item.status === 'review' && (
          <>
            <Button size="sm" style={{ height: 28, padding: '0 10px' }} icon={<Check size={12} />} onClick={() => move(item, { status: 'done', reviewStatus: 'passed' })}>{s.approve}</Button>
            <Button size="sm" variant="ghost" style={{ height: 28, padding: '0 10px' }} icon={<RotateCcw size={12} />} onClick={() => move(item, { status: 'todo', reviewStatus: 'rejected' })}>{s.reject}</Button>
          </>
        )}
        {item.status === 'done' && (
          <Chip tone={item.reviewStatus === 'rejected' ? 'warn' : 'ok'} dot>
            {item.reviewStatus === 'rejected' ? s.rejected : s.completed}
          </Chip>
        )}
        {item.status === 'failed' && <Chip tone="err" dot>{s.runFailed}</Chip>}
        {item.output && (
          <Button size="sm" variant="ghost" style={{ height: 28, padding: '0 8px' }} onClick={() => setOutputItem(item)}>{s.viewOutput}</Button>
        )}
        {item.output && (item.status === 'review' || item.status === 'done') && (
          <>
            <Button size="sm" variant="tonal" loading={genItem === item.id} style={{ height: 28, padding: '0 8px' }} onClick={() => makeDeliverable(item, 'pptx')}>PPTX</Button>
            <Button size="sm" variant="ghost" loading={genItem === item.id} style={{ height: 28, padding: '0 8px' }} onClick={() => makeDeliverable(item, 'html')}>HTML</Button>
          </>
        )}
      </div>
      <TaskRunPanel taskId={item.id} projectId={projectId} tasks={detail?.items || []} onNotify={onNotify} />
    </div>
  );

  return (
    <div style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <ScreenHeader
        title={s.title}
        desc={s.desc}
        actions={
          <Button size="sm" icon={<Plus size={14} />} onClick={() => setOpen(true)}>{s.newBrief}</Button>
        }
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}

      <Card style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span className="kb-subtitle" style={{ fontSize: 13.5 }}>{s.queue}</span>
          <span className="kb-caption">{zh ? `${jobs.length} 个最近任务` : `${jobs.length} recent jobs`}</span>
          <Button size="sm" variant="ghost" style={{ height: 26, padding: '0 8px', marginLeft: 'auto' }} onClick={loadJobs}>{s.refresh}</Button>
        </div>
        {jobs.length === 0 && <span className="kb-caption">{s.queueEmpty}</span>}
        {jobs.slice(0, 5).map((job) => {
          const statusText = JOB_STATUS[zh ? 'zh' : 'en'][job.status] || job.status;
          const tone = job.status === 'failed' ? 'err' : job.status === 'succeeded' ? 'ok' : job.status === 'cancelled' ? 'warn' : 'accent';
          return (
            <div key={job.jobId} style={{ padding: '8px 0', borderTop: '1px solid var(--kb-line)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Chip tone={tone as any} dot>{statusText}</Chip>
                <span className="kb-caption">{job.type}</span>
                <span className="kb-caption" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}>
                  {describeJobError(job) || job.model || job.providerKey || ''}
                </span>
                <span className="kb-caption" style={{ marginLeft: 'auto' }}>{job.progress || 0}%</span>
                {(job.status === 'running' || job.status === 'queued') && (
                  <Button size="sm" variant="ghost" style={{ height: 24, padding: '0 6px' }} onClick={() => stopJob(job)}>{s.cancelJob}</Button>
                )}
                {job.status === 'failed' && (
                  <Button size="sm" variant="ghost" style={{ height: 24, padding: '0 6px' }} onClick={() => againJob(job)}>{s.retryJob}</Button>
                )}
              </div>
              {(job.status === 'running' || job.status === 'queued') && (
                <div style={{ height: 4, background: 'var(--kb-surface-2)', borderRadius: 2, marginTop: 6, overflow: 'hidden' }}>
                  <div style={{ width: `${Math.max(2, job.progress || 0)}%`, height: '100%', background: 'var(--kb-accent)' }} />
                </div>
              )}
            </div>
          );
        })}
      </Card>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        {briefs.map((brief) => (
          <button
            key={brief.id}
            onClick={() => select(brief.id)}
            className={`kb-chip${brief.id === selectedId ? ' kb-chip--accent' : ''}`}
            style={{ height: 30, padding: '0 12px', cursor: 'pointer', border: 0 }}
          >
            {brief.title}
          </button>
        ))}
        {!loading && briefs.length === 0 && <span className="kb-caption">{s.noBriefs}</span>}
      </div>

      {detail ? (
        <>
          <Card style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="kb-subtitle" style={{ fontSize: 15 }}>{detail.brief.title}</span>
              <Chip>{detail.brief.industry || s.noIndustry}</Chip>
              <Chip tone="accent">{STATUS_LABEL[zh ? 'zh' : 'en'][detail.brief.status] || detail.brief.status}</Chip>
              <span className="kb-caption">{zh ? `${detail.items.length} 个任务项` : `${detail.items.length} items`}</span>
              {detail.items.length === 0 && (
                <Button size="sm" loading={planning} icon={<Sparkles size={13} />} style={{ marginLeft: 'auto' }} onClick={plan}>
                  {s.planBtn}
                </Button>
              )}
            </div>
            {detail.brief.rawInput && (
              <p className="kb-caption" style={{ margin: '10px 0 0', lineHeight: 1.6, maxHeight: 64, overflow: 'auto' }}>
                {detail.brief.rawInput}
              </p>
            )}
          </Card>

          {(() => {
            const ds = detail.brief.directionStatus || 'none';
            return (
              <Card style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="kb-subtitle" style={{ fontSize: 13.5 }}>{s.direction}</span>
                  <Chip tone={ds === 'approved' ? 'ok' : ds === 'proposed' ? 'warn' : 'accent'}>
                    {ds === 'approved' ? s.dirApproved : ds === 'proposed' ? s.dirProposed : s.dirNone}
                  </Chip>
                  <span className="kb-caption">{s.dirHint}</span>
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                    {ds !== 'approved' && (
                      <Button size="sm" variant="ghost" loading={directionBusy} onClick={proposeDir}>
                        {ds === 'proposed' ? s.regenerate : s.propose}
                      </Button>
                    )}
                    {ds === 'proposed' && (
                      <Button size="sm" loading={directionBusy} onClick={() => decideDir(true)}>{s.confirmDir}</Button>
                    )}
                    <Button size="sm" variant="tonal" loading={runningAll} disabled={ds === 'proposed'} onClick={runAll}>
                      {s.runAll}
                    </Button>
                  </div>
                </div>
                {detail.brief.directionText && (
                  <pre style={{ margin: '10px 0 0', whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 12.5, lineHeight: 1.6, maxHeight: 170, overflow: 'auto', color: 'var(--kb-text-2)' }}>
                    {detail.brief.directionText}
                  </pre>
                )}
              </Card>
            );
          })()}

          {detail.items.length > 0 ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(220px, 1fr))', gap: 12, flex: 1, minHeight: 0 }}>
              {COLUMNS.map((column) => {
                const items = detail.items.filter((item) => item.status === column.id);
                return (
                  <div key={column.id} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 4px 10px' }}>
                      <span className="kb-label">{COLUMN_LABEL[zh ? 'zh' : 'en'][column.id]}</span>
                      <Chip>{items.length}</Chip>
                    </div>
                    <div style={{ display: 'grid', gap: 8, overflow: 'auto', paddingRight: 4 }}>
                      {items.map(renderItem)}
                      {items.length === 0 && (
                        <div style={{ border: '1px dashed var(--kb-line)', borderRadius: 12, padding: 16, textAlign: 'center' }}>
                          <span className="kb-caption">{s.emptyColumn}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Card><p className="kb-caption" style={{ margin: 0 }}>{s.planHint}</p></Card>
          )}
        </>
      ) : (
        !loading && <Card><p className="kb-caption" style={{ margin: 0 }}>{s.selectBrief}</p></Card>
      )}

      <Dialog
        open={!!outputItem}
        title={outputItem ? (zh ? `产物 · ${outputItem.title}` : `Output · ${outputItem.title}`) : s.outputTitle}
        onClose={() => setOutputItem(null)}
        footer={<Button variant="ghost" onClick={() => setOutputItem(null)}>{s.close}</Button>}
      >
        <pre style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 12.5, fontFamily: 'var(--kb-font)', color: 'var(--kb-text-2)' }}>
          {outputItem?.output || s.noOutput}
        </pre>
      </Dialog>

      <Dialog open={open} title={s.newBriefTitle} onClose={() => setOpen(false)} footer={<Button onClick={submit}>{s.createBtn}</Button>}>
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField label={s.titleLabel} placeholder={s.titlePlaceholder} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <TextField label={s.industryLabel} placeholder={s.industryPlaceholder} value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} />
          <Textarea
            label={s.rawLabel}
            style={{ height: 110, padding: 10, resize: 'vertical', lineHeight: 1.6 }}
            placeholder={s.rawPlaceholder}
            value={form.rawInput}
            onChange={(e) => setForm({ ...form, rawInput: e.target.value })}
          />
        </div>
      </Dialog>
    </div>
  );
};

export default TasksScreen;
