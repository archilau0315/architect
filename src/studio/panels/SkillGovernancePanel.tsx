import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Select from '../../ui/Select';
import Textarea from '../../ui/Textarea';
import { useStudioUi } from '../ui/theme';
import {
  KnowledgeSkill,
  SkillCandidate,
  SkillMetric,
  SkillVersion,
  approveSkillVersion,
  createSkillVersion,
  fetchSkillCandidates,
  fetchSkillMetrics,
  fetchSkillVersions,
  restoreSkillById,
  retireSkillById,
  reviewSkillCandidate,
  rollbackSkillVersion,
  submitSkillCandidate
} from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    candidatesTitle: '技能候选审核',
    versionsTitle: '技能版本与 G4 审批',
    metricsTitle: '技能效果与退役',
    loading: '加载中…',
    candidatesEmpty: '还没有候选技能。资料抽取在治理开关开启时会先生成候选。',
    versionsEmpty: '还没有技能可管理版本。',
    metricsEmpty: '还没有技能指标。',
    candidatesLoadFailed: '候选技能加载失败',
    versionsLoadFailed: '技能版本加载失败',
    metricsLoadFailed: '技能指标加载失败',
    submitForReview: '提交审核',
    approveToDraft: '批准转草稿',
    reject: '拒绝',
    candidateSubmitted: '候选技能已提交审核',
    candidateApproved: '候选已转为草稿技能，请继续 G4 审批',
    candidateRejected: '候选已拒绝',
    submitFailed: '提交失败',
    reviewFailed: '审核失败',
    selectSkillFirst: '请先选择技能并填写内容',
    newVersionPlaceholder: '新版本内容',
    createDraftVersion: '创建草稿版本（不改现用）',
    draftCreated: '已创建草稿版本，等待 G4 审批',
    createFailed: '创建版本失败',
    approvePublish: 'G4 审批发布',
    setCurrent: '设为当前（回滚）',
    current: '当前',
    publishedAt: '发布',
    approveFailed: '审批失败',
    skillRetired: '技能已退役（归档）',
    retireFailed: '退役失败',
    skillRestored: '技能已恢复启用',
    restoreFailed: '恢复失败',
    restore: '恢复',
    retire: '退役',
    stDraft: '草稿',
    stInReview: '审核中',
    stPublished: '已发布',
    stRejected: '已拒绝',
    stArchived: '已归档'
  },
  en: {
    candidatesTitle: 'Candidates',
    versionsTitle: 'Versions & G4 approval',
    metricsTitle: 'Performance & retirement',
    loading: 'Loading…',
    candidatesEmpty: 'No candidates yet. With governance enabled, extraction creates candidates first.',
    versionsEmpty: 'No skills to version yet.',
    metricsEmpty: 'No skill metrics yet.',
    candidatesLoadFailed: 'Failed to load candidates',
    versionsLoadFailed: 'Failed to load skill versions',
    metricsLoadFailed: 'Failed to load skill metrics',
    submitForReview: 'Submit for review',
    approveToDraft: 'Approve',
    reject: 'Reject',
    candidateSubmitted: 'Candidate submitted for review',
    candidateApproved: 'Candidate converted to a draft skill. Continue with G4 approval',
    candidateRejected: 'Candidate rejected',
    submitFailed: 'Submit failed',
    reviewFailed: 'Review failed',
    selectSkillFirst: 'Select a skill and enter content first',
    newVersionPlaceholder: 'New version content',
    createDraftVersion: 'Create draft version (live skill unchanged)',
    draftCreated: 'Draft version created, pending G4 approval',
    createFailed: 'Failed to create version',
    approvePublish: 'Approve & publish (G4)',
    setCurrent: 'Set as current (rollback)',
    current: 'Current',
    publishedAt: 'Published',
    approveFailed: 'Approval failed',
    skillRetired: 'Skill retired (archived)',
    retireFailed: 'Retirement failed',
    skillRestored: 'Skill restored',
    restoreFailed: 'Restore failed',
    restore: 'Restore',
    retire: 'Retire',
    stDraft: 'Draft',
    stInReview: 'In review',
    stPublished: 'Published',
    stRejected: 'Rejected',
    stArchived: 'Archived'
  }
};

type Tone = 'neutral' | 'warn' | 'ok' | 'err';
type TextKey = keyof typeof TEXT.zh;

/** 候选状态 → 色调与文案键 */
const CANDIDATE_STATUS: Record<string, { tone: Tone; key: TextKey }> = {
  draft: { tone: 'neutral', key: 'stDraft' },
  in_review: { tone: 'warn', key: 'stInReview' },
  published: { tone: 'ok', key: 'stPublished' },
  rejected: { tone: 'err', key: 'stRejected' }
};
/** 版本状态 → 色调与文案键 */
const VERSION_STATUS: Record<string, { tone: Tone; key: TextKey }> = {
  draft: { tone: 'neutral', key: 'stDraft' },
  archived: { tone: 'warn', key: 'stArchived' },
  published: { tone: 'ok', key: 'stPublished' }
};
const shortTime = (v?: string | null) => (v ? String(v).replace('T', ' ').slice(0, 16) : '-');

/** C-03：技能版本（G4 审批/回滚）与候选审核 */
const SkillGovernancePanel: React.FC<{ skills: KnowledgeSkill[]; onNotify?: (msg: string) => void; onChanged?: () => void; focusSkillId?: number | null; focusNonce?: number }> = ({ skills, onNotify, onChanged, focusSkillId, focusNonce }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const statusText = (map: Record<string, { tone: Tone; key: TextKey }>, status: string) => {
    const entry = map[status];
    return entry ? s[entry.key] : status;
  };
  const [candidates, setCandidates] = useState<SkillCandidate[]>([]);
  const [skillId, setSkillId] = useState<number | ''>('');
  const [versions, setVersions] = useState<SkillVersion[]>([]);
  const [metrics, setMetrics] = useState<SkillMetric[]>([]);
  const [draftContent, setDraftContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const activeSkill = skills.find((skill) => skill.id === skillId) || null;

  const loadCandidates = async () => {
    try { setCandidates(await fetchSkillCandidates()); } catch (err: any) { onNotify?.(err?.message || s.candidatesLoadFailed); }
    finally { setLoading(false); }
  };
  const loadVersions = async (id: number | '') => {
    if (!id) { setVersions([]); return; }
    try { setVersions(await fetchSkillVersions(Number(id))); } catch (err: any) { onNotify?.(err?.message || s.versionsLoadFailed); }
  };

  const loadMetrics = async () => {
    try { setMetrics(await fetchSkillMetrics()); } catch (err: any) { onNotify?.(err?.message || s.metricsLoadFailed); }
  };

  useEffect(() => { void loadCandidates(); void loadMetrics(); }, []);
  useEffect(() => { void loadVersions(skillId); }, [skillId]);
  useEffect(() => {
    if (skillId === '' && skills.length > 0) setSkillId(skills[0].id);
  }, [skills, skillId]);
  useEffect(() => {
    if (focusSkillId && skills.some((skill) => skill.id === focusSkillId)) {
      setSkillId(focusSkillId);
      const timer = setTimeout(() => {
        document.getElementById('skill-governance-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 350);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [focusNonce]);
  useEffect(() => { setDraftContent(activeSkill?.content || ''); }, [activeSkill?.id]);

  const submitCandidate = async (id: number) => {
    setBusy(true);
    try { await submitSkillCandidate(id); onNotify?.(s.candidateSubmitted); await loadCandidates(); }
    catch (err: any) { onNotify?.(err?.message || s.submitFailed); }
    finally { setBusy(false); }
  };

  const reviewCandidate = async (candidate: SkillCandidate, decision: 'approve' | 'reject') => {
    const confirmText = zh
      ? `批准候选「${candidate.name}」并转为草稿技能？发布仍需 G4 审批。`
      : `Approve candidate "${candidate.name}" as a draft skill? Publishing still requires G4 approval.`;
    if (decision === 'approve' && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await reviewSkillCandidate(candidate.id, decision);
      onNotify?.(decision === 'approve' ? s.candidateApproved : s.candidateRejected);
      await loadCandidates();
      onChanged?.();
    } catch (err: any) { onNotify?.(err?.message || s.reviewFailed); }
    finally { setBusy(false); }
  };

  const createVersion = async () => {
    if (!activeSkill || !draftContent.trim()) { onNotify?.(s.selectSkillFirst); return; }
    setBusy(true);
    try {
      await createSkillVersion(activeSkill.id, { content: draftContent.trim() });
      onNotify?.(s.draftCreated);
      await loadVersions(activeSkill.id);
    } catch (err: any) { onNotify?.(err?.message || s.createFailed); }
    finally { setBusy(false); }
  };

  const approve = async (version: SkillVersion, rollback = false) => {
    const label = rollback
      ? (zh ? `回滚到 v${version.version}` : `Roll back to v${version.version}`)
      : (zh ? `发布 v${version.version}` : `Publish v${version.version}`);
    const confirmText = zh
      ? `${label}？将写入 G4 审核记录并更新现用技能。`
      : `${label}? This writes a G4 review record and updates the live skill.`;
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    try {
      if (rollback) await rollbackSkillVersion(version.id, 'UI 回滚');
      else await approveSkillVersion(version.id, 'UI G4 审批通过');
      onNotify?.(rollback
        ? (zh ? `已回滚到 v${version.version}` : `Rolled back to v${version.version}`)
        : (zh ? `v${version.version} 已通过 G4 发布` : `v${version.version} published after G4 approval`));
      await loadVersions(version.skillId);
      onChanged?.();
    } catch (err: any) { onNotify?.(err?.message || s.approveFailed); }
    finally { setBusy(false); }
  };

  const retire = async (metric: SkillMetric) => {
    const confirmText = zh
      ? `退役技能「${metric.name}」？退役后不参与任务生成，历史版本与统计保留。`
      : `Retire skill "${metric.name}"? Retired skills no longer run in generation; versions and metrics are kept.`;
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    try {
      await retireSkillById(metric.id);
      onNotify?.(s.skillRetired);
      await loadMetrics();
      onChanged?.();
    } catch (err: any) { onNotify?.(err?.message || s.retireFailed); }
    finally { setBusy(false); }
  };

  const restore = async (metric: SkillMetric) => {
    setBusy(true);
    try {
      await restoreSkillById(metric.id);
      onNotify?.(s.skillRestored);
      await loadMetrics();
      onChanged?.();
    } catch (err: any) { onNotify?.(err?.message || s.restoreFailed); }
    finally { setBusy(false); }
  };

  return (
    <div id="skill-governance-panel">
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span className="kb-label">{s.candidatesTitle}</span>
          <Chip>{candidates.length}</Chip>
        </div>
        {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}
        {!loading && candidates.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>{s.candidatesEmpty}</p>}
        {candidates.map((candidate) => (
          <div key={candidate.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
            <Chip tone={CANDIDATE_STATUS[candidate.status]?.tone || 'neutral'} style={{ fontSize: 11 }}>{statusText(CANDIDATE_STATUS, candidate.status)}</Chip>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="kb-body" style={{ fontSize: 13 }}>{candidate.name}</div>
              <div className="kb-caption">{String(candidate.content?.content || '').slice(0, 120)}</div>
            </div>
            {candidate.status === 'draft' && <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => submitCandidate(candidate.id)}>{s.submitForReview}</Button>}
            {candidate.status === 'in_review' && (
              <>
                <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => reviewCandidate(candidate, 'approve')}>{s.approveToDraft}</Button>
                <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => reviewCandidate(candidate, 'reject')}>{s.reject}</Button>
              </>
            )}
          </div>
        ))}
      </Card>

      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <span className="kb-label">{s.versionsTitle}</span>
          {versions.length > 0 && <Chip>{versions.length}</Chip>}
        </div>
        {skills.length === 0 ? (
          <p className="kb-caption" style={{ margin: 0 }}>{s.versionsEmpty}</p>
        ) : (
          <>
            <Select style={{ height: 30, maxWidth: 320 }} value={skillId} onChange={(e) => setSkillId(Number(e.target.value) || '')}>
              {skills.map((skill) => <option key={skill.id} value={skill.id}>{skill.name}{zh ? `（v${skill.version || 1} · ${statusText(CANDIDATE_STATUS, skill.status || 'published')}）` : ` (v${skill.version || 1} · ${statusText(CANDIDATE_STATUS, skill.status || 'published')})`}</option>)}
            </Select>
            {activeSkill && (
              <>
                <div style={{ marginTop: 8 }}>
                  <Textarea style={{ minHeight: 64 }} value={draftContent} onChange={(e) => setDraftContent(e.target.value)} placeholder={s.newVersionPlaceholder} />
                  <div style={{ marginTop: 6 }}>
                    <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={createVersion}>{s.createDraftVersion}</Button>
                  </div>
                </div>
                {versions.map((version) => {
                  const current = activeSkill.version === version.version && version.status === 'published';
                  return (
                    <div key={version.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
                      <span className="kb-body" style={{ fontSize: 12.5 }}>v{version.version}</span>
                      <Chip tone={VERSION_STATUS[version.status]?.tone || 'neutral'} style={{ fontSize: 11 }}>{statusText(VERSION_STATUS, version.status)}</Chip>
                      <span className="kb-caption" style={{ flex: 1, minWidth: 120 }}>{String(version.content?.content || '').slice(0, 80)}{(version.content?.content || '').length > 80 ? '…' : ''}</span>
                      <span className="kb-caption">{version.publishedAt ? `${s.publishedAt} ${shortTime(version.publishedAt)}` : shortTime(version.createdAt)}</span>
                      {version.status === 'draft' && <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => approve(version)}>{s.approvePublish}</Button>}
                      {!current && version.status !== 'draft' && <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => approve(version, true)}>{s.setCurrent}</Button>}
                      {current && <Chip tone="ok" style={{ fontSize: 11 }}>{s.current}</Chip>}
                    </div>
                  );
                })}
              </>
            )}
          </>
        )}
      </Card>
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span className="kb-label">{s.metricsTitle}</span>
          <Chip>{metrics.length}</Chip>
        </div>
        {metrics.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>{s.metricsEmpty}</p>}
        {metrics.map((metric) => (
          <div key={metric.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
            <Chip tone={metric.status === 'archived' ? 'err' : metric.status === 'published' ? 'ok' : 'warn'} style={{ fontSize: 11 }}>{statusText(VERSION_STATUS, metric.status)}</Chip>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="kb-body" style={{ fontSize: 13 }}>{metric.name}</div>
              <div className="kb-caption">
                {zh ? `运行 ${metric.runCount} · 通过 ${metric.passRuns}` : `Runs ${metric.runCount} · Passed ${metric.passRuns}`}{metric.passRate != null ? (zh ? ` · 通过率 ${Math.round(metric.passRate * 100)}%` : ` · Pass rate ${Math.round(metric.passRate * 100)}%`) : ''}{metric.lastRunAt ? (zh ? ` · 最近 ${String(metric.lastRunAt).slice(0, 10)}` : ` · Last ${String(metric.lastRunAt).slice(0, 10)}`) : ''}
              </div>
            </div>
            {metric.status === 'archived'
              ? <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => restore(metric)}>{s.restore}</Button>
              : <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => retire(metric)}>{s.retire}</Button>}
          </div>
        ))}
      </Card>
    </div>
  );
};

export default SkillGovernancePanel;
