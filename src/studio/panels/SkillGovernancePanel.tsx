import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Select from '../../ui/Select';
import Textarea from '../../ui/Textarea';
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

const candidateTone: Record<string, 'neutral' | 'warn' | 'ok' | 'err'> = {
  draft: 'neutral', in_review: 'warn', published: 'ok', rejected: 'err'
};
const versionTone: Record<string, 'neutral' | 'warn' | 'ok' | 'err'> = {
  draft: 'neutral', archived: 'warn', published: 'ok'
};
const shortTime = (v?: string | null) => (v ? String(v).replace('T', ' ').slice(0, 16) : '-');

/** C-03：技能版本（G4 审批/回滚）与候选审核 */
const SkillGovernancePanel: React.FC<{ skills: KnowledgeSkill[]; onNotify?: (msg: string) => void; onChanged?: () => void; focusSkillId?: number | null; focusNonce?: number }> = ({ skills, onNotify, onChanged, focusSkillId, focusNonce }) => {
  const [candidates, setCandidates] = useState<SkillCandidate[]>([]);
  const [skillId, setSkillId] = useState<number | ''>('');
  const [versions, setVersions] = useState<SkillVersion[]>([]);
  const [metrics, setMetrics] = useState<SkillMetric[]>([]);
  const [draftContent, setDraftContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const activeSkill = skills.find((s) => s.id === skillId) || null;

  const loadCandidates = async () => {
    try { setCandidates(await fetchSkillCandidates()); } catch (err: any) { onNotify?.(err?.message || '候选技能加载失败'); }
    finally { setLoading(false); }
  };
  const loadVersions = async (id: number | '') => {
    if (!id) { setVersions([]); return; }
    try { setVersions(await fetchSkillVersions(Number(id))); } catch (err: any) { onNotify?.(err?.message || '技能版本加载失败'); }
  };

  const loadMetrics = async () => {
    try { setMetrics(await fetchSkillMetrics()); } catch (err: any) { onNotify?.(err?.message || '技能指标加载失败'); }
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
    try { await submitSkillCandidate(id); onNotify?.('候选技能已提交审核'); await loadCandidates(); }
    catch (err: any) { onNotify?.(err?.message || '提交失败'); }
    finally { setBusy(false); }
  };

  const reviewCandidate = async (candidate: SkillCandidate, decision: 'approve' | 'reject') => {
    if (decision === 'approve' && !window.confirm(`批准候选「${candidate.name}」并转为草稿技能？发布仍需 G4 审批。`)) return;
    setBusy(true);
    try {
      await reviewSkillCandidate(candidate.id, decision);
      onNotify?.(decision === 'approve' ? '候选已转为草稿技能，请继续 G4 审批' : '候选已拒绝');
      await loadCandidates();
      onChanged?.();
    } catch (err: any) { onNotify?.(err?.message || '审核失败'); }
    finally { setBusy(false); }
  };

  const createVersion = async () => {
    if (!activeSkill || !draftContent.trim()) { onNotify?.('请先选择技能并填写内容'); return; }
    setBusy(true);
    try {
      await createSkillVersion(activeSkill.id, { content: draftContent.trim() });
      onNotify?.('已创建草稿版本，等待 G4 审批');
      await loadVersions(activeSkill.id);
    } catch (err: any) { onNotify?.(err?.message || '创建版本失败'); }
    finally { setBusy(false); }
  };

  const approve = async (version: SkillVersion, rollback = false) => {
    const label = rollback ? `回滚到 v${version.version}` : `发布 v${version.version}`;
    if (!window.confirm(`${label}？将写入 G4 审核记录并更新现用技能。`)) return;
    setBusy(true);
    try {
      if (rollback) await rollbackSkillVersion(version.id, 'UI 回滚');
      else await approveSkillVersion(version.id, 'UI G4 审批通过');
      onNotify?.(rollback ? `已回滚到 v${version.version}` : `v${version.version} 已通过 G4 发布`);
      await loadVersions(version.skillId);
      onChanged?.();
    } catch (err: any) { onNotify?.(err?.message || '审批失败'); }
    finally { setBusy(false); }
  };

  const retire = async (metric: SkillMetric) => {
    if (!window.confirm(`退役技能「${metric.name}」？退役后不参与任务生成，历史版本与统计保留。`)) return;
    setBusy(true);
    try {
      await retireSkillById(metric.id);
      onNotify?.('技能已退役（归档）');
      await loadMetrics();
      onChanged?.();
    } catch (err: any) { onNotify?.(err?.message || '退役失败'); }
    finally { setBusy(false); }
  };

  const restore = async (metric: SkillMetric) => {
    setBusy(true);
    try {
      await restoreSkillById(metric.id);
      onNotify?.('技能已恢复启用');
      await loadMetrics();
      onChanged?.();
    } catch (err: any) { onNotify?.(err?.message || '恢复失败'); }
    finally { setBusy(false); }
  };

  return (
    <div id="skill-governance-panel">
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span className="kb-label">技能候选审核</span>
          <Chip>{candidates.length}</Chip>
        </div>
        {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}
        {!loading && candidates.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>还没有候选技能。资料抽取在治理开关开启时会先生成候选。</p>}
        {candidates.map((candidate) => (
          <div key={candidate.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
            <Chip tone={candidateTone[candidate.status] || 'neutral'} style={{ fontSize: 11 }}>{candidate.status}</Chip>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="kb-body" style={{ fontSize: 13 }}>{candidate.name}</div>
              <div className="kb-caption">{String(candidate.content?.content || '').slice(0, 120)}</div>
            </div>
            {candidate.status === 'draft' && <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => submitCandidate(candidate.id)}>提交审核</Button>}
            {candidate.status === 'in_review' && (
              <>
                <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => reviewCandidate(candidate, 'approve')}>批准转草稿</Button>
                <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => reviewCandidate(candidate, 'reject')}>拒绝</Button>
              </>
            )}
          </div>
        ))}
      </Card>

      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <span className="kb-label">技能版本与 G4 审批</span>
          {versions.length > 0 && <Chip>{versions.length}</Chip>}
        </div>
        {skills.length === 0 ? (
          <p className="kb-caption" style={{ margin: 0 }}>还没有技能可管理版本。</p>
        ) : (
          <>
            <Select style={{ height: 30, maxWidth: 320 }} value={skillId} onChange={(e) => setSkillId(Number(e.target.value) || '')}>
              {skills.map((skill) => <option key={skill.id} value={skill.id}>{skill.name}（v{skill.version || 1} · {skill.status || 'published'}）</option>)}
            </Select>
            {activeSkill && (
              <>
                <div style={{ marginTop: 8 }}>
                  <Textarea style={{ minHeight: 64 }} value={draftContent} onChange={(e) => setDraftContent(e.target.value)} placeholder="新版本内容" />
                  <div style={{ marginTop: 6 }}>
                    <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={createVersion}>创建草稿版本（不改现用）</Button>
                  </div>
                </div>
                {versions.map((version) => {
                  const current = activeSkill.version === version.version && version.status === 'published';
                  return (
                    <div key={version.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
                      <span className="kb-body" style={{ fontSize: 12.5 }}>v{version.version}</span>
                      <Chip tone={versionTone[version.status] || 'neutral'} style={{ fontSize: 11 }}>{version.status}</Chip>
                      <span className="kb-caption" style={{ flex: 1, minWidth: 120 }}>{String(version.content?.content || '').slice(0, 80)}{(version.content?.content || '').length > 80 ? '…' : ''}</span>
                      <span className="kb-caption">{version.publishedAt ? `发布 ${shortTime(version.publishedAt)}` : shortTime(version.createdAt)}</span>
                      {version.status === 'draft' && <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => approve(version)}>G4 审批发布</Button>}
                      {!current && version.status !== 'draft' && <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => approve(version, true)}>设为当前（回滚）</Button>}
                      {current && <Chip tone="ok" style={{ fontSize: 11 }}>当前</Chip>}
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
          <span className="kb-label">技能效果与退役</span>
          <Chip>{metrics.length}</Chip>
        </div>
        {metrics.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>还没有技能指标。</p>}
        {metrics.map((metric) => (
          <div key={metric.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
            <Chip tone={metric.status === 'archived' ? 'err' : metric.status === 'published' ? 'ok' : 'warn'} style={{ fontSize: 11 }}>{metric.status}</Chip>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="kb-body" style={{ fontSize: 13 }}>{metric.name}</div>
              <div className="kb-caption">
                运行 {metric.runCount} · 通过 {metric.passRuns}{metric.passRate != null ? ` · 通过率 ${Math.round(metric.passRate * 100)}%` : ''}{metric.lastRunAt ? ` · 最近 ${String(metric.lastRunAt).slice(0, 10)}` : ''}
              </div>
            </div>
            {metric.status === 'archived'
              ? <Button size="sm" variant="tonal" loading={busy} style={{ height: 26 }} onClick={() => restore(metric)}>恢复</Button>
              : <Button size="sm" variant="ghost" loading={busy} style={{ height: 26 }} onClick={() => retire(metric)}>退役</Button>}
          </div>
        ))}
      </Card>
    </div>
  );
};

export default SkillGovernancePanel;
