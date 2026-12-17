import React, { useEffect, useState } from 'react';
import { Check, Plus, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Dialog from '../../ui/Dialog';
import TextField from '../../ui/TextField';
import { ScreenHeader } from './ScreenHeader';
import TaskRunPanel from '../panels/TaskRunPanel';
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

const STATUS_LABEL: Record<string, string> = {
  draft: '草稿',
  planned: '已拆解',
  running: '执行中',
  review: '待审核',
  done: '完成',
  cancelled: '已取消'
};

const COLUMNS: Array<{ id: BriefItem['status']; title: string }> = [
  { id: 'todo', title: '待开始' },
  { id: 'running', title: '进行中' },
  { id: 'review', title: '待审核' },
  { id: 'done', title: '已完成' }
];

const TasksScreen: React.FC<{ onNotify?: (msg: string) => void; projectId?: number | null; focusBriefId?: number | null; focusTaskId?: number | null; focusNonce?: number }> = ({ onNotify, projectId, focusBriefId, focusTaskId, focusNonce }) => {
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
      onNotify?.('已生成方向建议，请确认后执行');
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
      onNotify?.(approve ? '方向已确认，可以执行' : '已退回方向建议');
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
      onNotify?.(failed.length ? `执行完成，${failed.length} 项未成功` : '全部任务项已执行');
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
      onNotify?.('已请求取消任务');
      loadJobs();
    } catch (err: any) {
      onNotify?.(describeError(err));
    }
  };

  const againJob = async (job: StudioJob) => {
    try {
      await retryJob(job.jobId);
      onNotify?.('已重新提交');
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
      setError(err?.message || '任务单加载失败');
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
      onNotify?.(err?.message || '读取失败');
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
      onNotify?.('任务单已创建');
      await loadBriefs(id);
    } catch (err: any) {
      onNotify?.(err?.message || '创建失败');
    }
  };

  const plan = async () => {
    if (!selectedId) return;
    setPlanning(true);
    try {
      const result = await planBrief(selectedId);
      setDetail(result);
      onNotify?.(result.planSource === 'ai'
        ? `AI 拆解 ${result.items.length} 项`
        : `已用模板拆解 ${result.items.length} 项`);
      await loadBriefs(selectedId);
    } catch (err: any) {
      onNotify?.(err?.message || '拆解失败');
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
      onNotify?.(err?.message || '更新失败');
    }
  };

  const makeDeliverable = async (item: BriefItem, type: 'pptx' | 'html') => {
    setGenItem(item.id);
    try {
      const result = await createItemDeliverable(item.id, type);
      onNotify?.(`已生成 ${type.toUpperCase()} · v${result.version}`);
    } catch (err: any) {
      onNotify?.(err?.message || '生成失败');
    } finally {
      setGenItem(null);
    }
  };

  const start = async (item: BriefItem) => {
    try {
      await runBriefItem(item.id);
      if (selectedId) setDetail(await fetchBrief(selectedId));
      onNotify?.('已提交执行，完成后自动进入待审核');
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
        <select
          className="kb-input"
          aria-label="分派员工"
          title="分派员工"
          style={{ height: 26, maxWidth: 170, marginLeft: 'auto' }}
          value={item.agentId || ''}
          onChange={(e) => move(item, { agentId: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">未分派</option>
          {employeeAgents.map((agent) => (
            <option key={agent.id} value={agent.id}>{agent.name}（{agent.employeeName}）</option>
          ))}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        {item.status === 'todo' && (
          <Button size="sm" variant="tonal" style={{ height: 28, padding: '0 10px' }} icon={<Sparkles size={12} />} onClick={() => start(item)}>开始执行</Button>
        )}
        {item.status === 'running' && (
          <Button size="sm" variant="tonal" style={{ height: 28, padding: '0 10px' }} icon={<Send size={12} />} onClick={() => move(item, { status: 'review' })}>提交审核</Button>
        )}
        {item.status === 'review' && (
          <>
            <Button size="sm" style={{ height: 28, padding: '0 10px' }} icon={<Check size={12} />} onClick={() => move(item, { status: 'done', reviewStatus: 'passed' })}>通过</Button>
            <Button size="sm" variant="ghost" style={{ height: 28, padding: '0 10px' }} icon={<RotateCcw size={12} />} onClick={() => move(item, { status: 'todo', reviewStatus: 'rejected' })}>退回</Button>
          </>
        )}
        {item.status === 'done' && (
          <Chip tone={item.reviewStatus === 'rejected' ? 'warn' : 'ok'} dot>
            {item.reviewStatus === 'rejected' ? '已退回' : '已完成'}
          </Chip>
        )}
        {item.status === 'failed' && <Chip tone="err" dot>执行失败</Chip>}
        {item.output && (
          <Button size="sm" variant="ghost" style={{ height: 28, padding: '0 8px' }} onClick={() => setOutputItem(item)}>查看产物</Button>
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
        title="任务单"
        desc="拆解、分派、审核；先确认范围，再进入执行"
        actions={
          <Button size="sm" icon={<Plus size={14} />} onClick={() => setOpen(true)}>新建任务单</Button>
        }
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}

      <Card style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span className="kb-subtitle" style={{ fontSize: 13.5 }}>运行队列</span>
          <span className="kb-caption">{jobs.length} 个最近任务</span>
          <Button size="sm" variant="ghost" style={{ height: 26, padding: '0 8px', marginLeft: 'auto' }} onClick={loadJobs}>刷新</Button>
        </div>
        {jobs.length === 0 && <span className="kb-caption">队列为空，执行任务后会出现在这里。</span>}
        {jobs.slice(0, 5).map((job) => {
          const statusText = job.status === 'queued' ? '排队' : job.status === 'running' ? '执行中' : job.status === 'succeeded' ? '完成' : job.status === 'failed' ? '失败' : '已取消';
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
                  <Button size="sm" variant="ghost" style={{ height: 24, padding: '0 6px' }} onClick={() => stopJob(job)}>取消</Button>
                )}
                {job.status === 'failed' && (
                  <Button size="sm" variant="ghost" style={{ height: 24, padding: '0 6px' }} onClick={() => againJob(job)}>重试</Button>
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
        {!loading && briefs.length === 0 && <span className="kb-caption">还没有任务单，先新建一个。</span>}
      </div>

      {detail ? (
        <>
          <Card style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="kb-subtitle" style={{ fontSize: 15 }}>{detail.brief.title}</span>
              <Chip>{detail.brief.industry || '未填行业'}</Chip>
              <Chip tone="accent">{STATUS_LABEL[detail.brief.status] || detail.brief.status}</Chip>
              <span className="kb-caption">{detail.items.length} 个任务项</span>
              {detail.items.length === 0 && (
                <Button size="sm" loading={planning} icon={<Sparkles size={13} />} style={{ marginLeft: 'auto' }} onClick={plan}>
                  拆解为任务项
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
                  <span className="kb-subtitle" style={{ fontSize: 13.5 }}>方向确认</span>
                  <Chip tone={ds === 'approved' ? 'ok' : ds === 'proposed' ? 'warn' : 'accent'}>
                    {ds === 'approved' ? '已确认' : ds === 'proposed' ? '待确认' : '未开始'}
                  </Chip>
                  <span className="kb-caption">确认方向后才会执行；待确认时会拒绝执行</span>
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                    {ds !== 'approved' && (
                      <Button size="sm" variant="ghost" loading={directionBusy} onClick={proposeDir}>
                        {ds === 'proposed' ? '重新生成' : '生成方向建议'}
                      </Button>
                    )}
                    {ds === 'proposed' && (
                      <Button size="sm" loading={directionBusy} onClick={() => decideDir(true)}>确认方向</Button>
                    )}
                    <Button size="sm" variant="tonal" loading={runningAll} disabled={ds === 'proposed'} onClick={runAll}>
                      一键执行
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
                      <span className="kb-label">{column.title}</span>
                      <Chip>{items.length}</Chip>
                    </div>
                    <div style={{ display: 'grid', gap: 8, overflow: 'auto', paddingRight: 4 }}>
                      {items.map(renderItem)}
                      {items.length === 0 && (
                        <div style={{ border: '1px dashed var(--kb-line)', borderRadius: 12, padding: 16, textAlign: 'center' }}>
                          <span className="kb-caption">空</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Card><p className="kb-caption" style={{ margin: 0 }}>点“拆解为任务项”，系统会按员工职责生成 7 条任务。</p></Card>
          )}
        </>
      ) : (
        !loading && <Card><p className="kb-caption" style={{ margin: 0 }}>选择或新建一个任务单开始。</p></Card>
      )}

      <Dialog
        open={!!outputItem}
        title={outputItem ? `产物 · ${outputItem.title}` : '产物'}
        onClose={() => setOutputItem(null)}
        footer={<Button variant="ghost" onClick={() => setOutputItem(null)}>关闭</Button>}
      >
        <pre style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 12.5, fontFamily: 'var(--kb-font)', color: 'var(--kb-text-2)' }}>
          {outputItem?.output || '暂无产物'}
        </pre>
      </Dialog>

      <Dialog open={open} title="新建任务单" onClose={() => setOpen(false)} footer={<Button onClick={submit}>创建</Button>}>
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField label="标题" placeholder="例如：湖畔民宿 · 招商提案" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <TextField label="行业" placeholder="建筑 / 品牌 / 电商 / 教育 / 游戏" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} />
          <label className="kb-field">
            <span className="kb-field__label">设计条件 / 甲方原文</span>
            <textarea
              className="kb-input"
              style={{ height: 110, padding: 10, resize: 'vertical', lineHeight: 1.6 }}
              placeholder="把甲方要求粘进来，拆解时会作为约束"
              value={form.rawInput}
              onChange={(e) => setForm({ ...form, rawInput: e.target.value })}
            />
          </label>
        </div>
      </Dialog>
    </div>
  );
};

export default TasksScreen;
