import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
import { QualityResult, ReviewQueue, decideReviewTask, fetchProjectQuality, fetchReviewQueue } from '../api/studioClient';

const TONE: Record<string, 'ok' | 'warn' | 'err'> = { pass: 'ok', warn: 'warn', fail: 'err' };
const LABEL: Record<string, { zh: string; en: string }> = {
  pass: { zh: '通过', en: 'Pass' },
  warn: { zh: '提醒', en: 'Warning' },
  fail: { zh: '未通过', en: 'Fail' }
};

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '质量检查与审核工作台',
    checking: '检查中…',
    qualityPass: '质量检查通过',
    qualityFail: '存在未通过项',
    summary: '待审核任务',
    draftDeliverables: '草稿交付',
    pendingReviews: '待处理审核',
    refresh: '刷新',
    empty: '当前没有待审核项。可将任务项或交付草稿送到这里审核。',
    taskPrefix: '任务 #',
    submitterPrefix: '提交人：',
    viewTask: '查看任务',
    commentPlaceholder: '审核意见（可选）',
    approve: '通过',
    reject: '退回',
    approved: '任务已通过',
    returned: '任务已退回',
    decideFailed: '审核失败',
    loadFailed: '审核队列加载失败',
    draft: '草稿',
    viewSourceFile: '查看源文件',
    confirmG3: '请在交付面板确认 G3',
    reviewerPrefix: '审批人：',
    viewOrigin: '查看来源'
  },
  en: {
    title: 'Quality checks & review',
    checking: 'Checking…',
    qualityPass: 'Quality checks passed',
    qualityFail: 'Some checks failed',
    summary: 'Tasks to review',
    draftDeliverables: 'Draft deliverables',
    pendingReviews: 'Pending reviews',
    refresh: 'Refresh',
    empty: 'Nothing to review right now. Send task items or draft deliverables here for review.',
    taskPrefix: 'Task #',
    submitterPrefix: 'Submitted by: ',
    viewTask: 'View task',
    commentPlaceholder: 'Review note (optional)',
    approve: 'Approve',
    reject: 'Reject',
    approved: 'Task approved',
    returned: 'Task sent back',
    decideFailed: 'Review action failed',
    loadFailed: 'Failed to load the review queue',
    draft: 'Draft',
    viewSourceFile: 'View source file',
    confirmG3: 'Confirm G3 in the delivery panel',
    reviewerPrefix: 'Reviewer: ',
    viewOrigin: 'View source'
  }
};

/** D-04 质量检查与审核工作台（项目级） */
const ReviewWorkbenchPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void; onChanged?: () => void }> = ({ projectId, onNotify, onChanged }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [quality, setQuality] = useState<QualityResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [comments, setComments] = useState<Record<number, string>>({});

  const load = async () => {
    try {
      const [q, qualityResult] = await Promise.all([
        fetchReviewQueue(projectId),
        fetchProjectQuality(projectId).catch(() => null)
      ]);
      setQueue(q);
      setQuality(qualityResult);
    } catch (err: any) {
      onNotify?.(err?.message || s.loadFailed);
    }
  };

  useEffect(() => {
    setQueue(null);
    setQuality(null);
    void load();
  }, [projectId]);

  const decide = async (taskId: number, decision: 'approve' | 'reject') => {
    setBusy(true);
    try {
      await decideReviewTask(taskId, decision, comments[taskId] || '');
      onNotify?.(decision === 'approve' ? s.approved : s.returned);
      setComments((prev) => ({ ...prev, [taskId]: '' }));
      await load();
      onChanged?.();
    } catch (err: any) {
      onNotify?.(err?.message || s.decideFailed);
    } finally {
      setBusy(false);
    }
  };

  const openReviewSource = (review: ReviewQueue['reviews'][number]) => {
    if (review.gate === 'g4' || review.targetType === 'skill_version') {
      window.dispatchEvent(new CustomEvent('studio:open-skill', { detail: { skillId: review.skillId } }));
      return;
    }
    const targetId = review.gate === 'g1' ? 'design-brief-panel' : review.gate === 'g2' ? 'directions-panel' : 'delivery-panel';
    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const pendingTaskCount = queue?.tasks?.length || 0;
  const draftCount = queue?.draftDeliverables?.length || 0;
  const reviewCount = queue?.reviews?.length || 0;

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        <Chip tone={quality ? (quality.passed ? 'ok' : 'err') : 'neutral'} style={{ fontSize: 11 }}>
          {quality ? (quality.passed ? s.qualityPass : s.qualityFail) : s.checking}
        </Chip>
        <span className="kb-caption">{s.summary} {pendingTaskCount} · {s.draftDeliverables} {draftCount} · {s.pendingReviews} {reviewCount}</span>
        <Button size="sm" variant="ghost" style={{ height: 24, marginLeft: 'auto' }} onClick={() => void load()}>{s.refresh}</Button>
      </div>

      {quality && quality.checks.length > 0 && (
        <div style={{ display: 'grid', gap: 4, marginBottom: 8 }}>
          {quality.checks.map((check) => (
            <div key={check.key} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <Chip tone={TONE[check.status] || 'neutral'} style={{ fontSize: 10 }}>{LABEL[check.status]?.[lang] || check.status}</Chip>
              <span className="kb-caption">{check.message}</span>
            </div>
          ))}
        </div>
      )}

      {pendingTaskCount === 0 && draftCount === 0 && reviewCount === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>{s.empty}</p>
      )}

      {queue?.tasks?.map((task) => (
        <div key={task.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
          <span className="kb-caption">{s.taskPrefix}{task.id}</span>
          <span className="kb-body" style={{ fontSize: 12.5 }}>{task.title}</span>
          <span className="kb-caption">{task.planTitle}</span>
          <span className="kb-caption">{s.submitterPrefix}{task.submitter || task.submitterId || '-'}</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 4, alignItems: 'center' }}>
            <Button
              size="sm"
              variant="ghost"
              style={{ height: 26 }}
              onClick={() => window.dispatchEvent(new CustomEvent('studio:open-task', { detail: { briefId: task.briefId, taskId: task.id } }))}
            >
              {s.viewTask}
            </Button>
            <TextField
              className="min-w-[150px]"
              style={{ height: 26 }}
              placeholder={s.commentPlaceholder}
              value={comments[task.id] || ''}
              onChange={(e) => setComments((prev) => ({ ...prev, [task.id]: e.target.value }))}
            />
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => decide(task.id, 'approve')}>{s.approve}</Button>
            <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => decide(task.id, 'reject')}>{s.reject}</Button>
          </span>
        </div>
      ))}

      {queue?.draftDeliverables?.map((d) => (
        <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 0', borderTop: '1px solid var(--kb-line)' }}>
          <Chip tone="warn" style={{ fontSize: 10 }}>{s.draft}</Chip>
          <span className="kb-caption">{d.title} · v{d.version} · {(d.formats || []).join(' / ')}</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            {d.fileUrl && <a className="kb-caption" href={d.fileUrl} target="_blank" rel="noreferrer">{s.viewSourceFile}</a>}
            <span className="kb-caption">{s.confirmG3}</span>
          </span>
        </div>
      ))}

      {queue?.reviews?.map((r) => (
        <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 0', borderTop: '1px solid var(--kb-line)' }}>
          <Chip tone={r.status === 'returned' ? 'warn' : 'neutral'} style={{ fontSize: 10 }}>{r.gate.toUpperCase()} · {r.status}</Chip>
          <span className="kb-caption">{r.targetType} #{r.targetId}{r.comment ? ` · ${r.comment}` : ''}</span>
          {r.reviewer && <span className="kb-caption">{s.reviewerPrefix}{r.reviewer}</span>}
          <Button size="sm" variant="ghost" style={{ height: 24, marginLeft: 'auto' }} onClick={() => openReviewSource(r)}>{s.viewOrigin}</Button>
        </div>
      ))}
    </Card>
  );
};

export default ReviewWorkbenchPanel;
