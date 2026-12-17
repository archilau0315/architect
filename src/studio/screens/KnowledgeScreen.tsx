import React, { useEffect, useRef, useState } from 'react';
import { FileText, FolderInput, Search, Trash2, Upload, Plus } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Dialog from '../../ui/Dialog';
import TextField from '../../ui/TextField';
import { ScreenHeader } from './ScreenHeader';
import ConsentDialog from '../panels/ConsentDialog';
import SkillGovernancePanel from '../panels/SkillGovernancePanel';
import {
  ConsentDetails,
  KnowledgeChunk,
  KnowledgeSearchHit,
  KnowledgeSkill,
  KnowledgeSource,
  createJob,
  getJob,
  StudioJob,
  createSkill,
  extractSkill,
  deleteKnowledgeSource,
  deleteSkill,
  fetchKnowledgeSources,
  fetchSkillGovernanceStatus,
  fetchSkills,
  getKnowledgeSource,
  ingestKnowledge,
  uploadKnowledgeFile,
  searchKnowledge,
  knowledgeAssetUrl,
  updateSkill
} from '../api/studioClient';

const fmtSize = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const parseRulesInput = (text: string): Array<{ type: string; value: string | number; message?: string }> => {
  const raw = String(text || '').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }
  return raw.split(/\n+/).map((line) => {
    const m = line.match(/^(contains|notContains|regex|min)\s*[:：]\s*(.*?)(?:\s*\|\s*(.*))?$/);
    if (!m) return null;
    return { type: m[1], value: m[1] === 'min' ? Number(m[2]) : m[2].trim(), message: (m[3] || '').trim() };
  }).filter((item): item is { type: string; value: string | number; message: string } => Boolean(item));
};

const TRIGGER_OPTIONS = ['', 'program', 'plan', 'outline', 'site', 'materials', 'slides', 'research', 'strategy', 'visual', 'page', 'review', 'drawings'];
const ROLE_OPTIONS = ['', 'strategist', 'visual', 'storyboard', 'layout', 'frontend'];

const KnowledgeScreen: React.FC<{ onNotify?: (msg: string) => void; projectId?: number | null; focusSkillId?: number | null; focusNonce?: number }> = ({ onNotify, projectId, focusSkillId, focusNonce }) => {
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [skills, setSkills] = useState<KnowledgeSkill[]>([]);
  const [governanceEnabled, setGovernanceEnabled] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ source: KnowledgeSource; chunks: KnowledgeChunk[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<KnowledgeSearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [skillOpen, setSkillOpen] = useState(false);
  const [dirOpen, setDirOpen] = useState(false);
  const [dirPath, setDirPath] = useState('E:\\\\media\\\\redbook');
  const [dirJob, setDirJob] = useState<StudioJob | null>(null);
  const [dirBusy, setDirBusy] = useState(false);
  const [skillForm, setSkillForm] = useState({ name: '', content: '', kind: 'style', triggerKind: '', roleKey: '', rulesText: '' });
  const [skillBusy, setSkillBusy] = useState(false);
  const [consent, setConsent] = useState<ConsentDetails | null>(null);
  const [extractSourceId, setExtractSourceId] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async (reset = false) => {
    setLoading(true);
    setError('');
    try {
      const [list, skillList, govEnabled] = await Promise.all([
        fetchKnowledgeSources(projectId), fetchSkills(), fetchSkillGovernanceStatus().catch(() => false)
      ]);
      setSources(list);
      setSkills(skillList);
      setGovernanceEnabled(govEnabled);
      if (list.length > 0 && (reset || activeId === null)) setActiveId(list[0].id);
      if (list.length === 0) setActiveId(null);
    } catch (err: any) {
      setError(err?.message || '知识库加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveId(null);
    setDetail(null);
    setHits(null);
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    if (activeId === null) {
      setDetail(null);
      return;
    }
    getKnowledgeSource(activeId)
      .then(setDetail)
      .catch((err: any) => setError(err?.message || '来源读取失败'));
  }, [activeId]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    let ok = 0;
    const failed: string[] = [];

    for (const file of Array.from(files)) {
      const name = file.name.toLowerCase();
      const supported = /\.(pdf|docx|txt|md|markdown|html|htm|json|csv)$/.test(name);
      if (!supported) {
        failed.push(`${file.name}（暂支持 pdf/docx/txt/md/html/json/csv）`);
        continue;
      }
      try {
        if (/\.(pdf|docx)$/.test(name)) {
          await uploadKnowledgeFile(file, projectId);
        } else {
          const content = await file.text();
          await ingestKnowledge({ name: file.name, content, mime: file.type || undefined, projectId: projectId || undefined });
        }
        ok += 1;
      } catch (err: any) {
        failed.push(`${file.name}（${err?.message || '导入失败'}）`);
      }
    }

    setImporting(false);
    if (fileRef.current) fileRef.current.value = '';
    if (ok > 0) onNotify?.(`已导入 ${ok} 份资料`);
    if (failed.length > 0) setError(failed.join('；'));
    await load();
  };

  const startDirImport = async () => {
    if (!dirPath.trim()) return;
    setDirBusy(true);
    setDirJob(null);
    try {
      const { jobId } = await createJob({
        type: 'knowledge_import',
        providerKey: 'local',
        model: 'local',
        input: { path: dirPath.trim(), limit: 300, projectId: projectId || undefined }
      });
      const poll = async () => {
        try {
          const job = await getJob(jobId);
          setDirJob(job);
          if (job.status === 'succeeded') {
            setDirBusy(false);
            await load();
            onNotify?.('目录导入完成');
            return;
          }
          if (job.status === 'failed' || job.status === 'cancelled') {
            setDirBusy(false);
            onNotify?.(job.error?.message || '导入失败');
            return;
          }
          setTimeout(poll, 2000);
        } catch (err: any) {
          setDirBusy(false);
          onNotify?.(err?.message || '导入失败');
        }
      };
      poll();
    } catch (err: any) {
      setDirBusy(false);
      onNotify?.(err?.message || '导入失败');
    }
  };

  const runSearch = async () => {
    if (!query.trim()) {
      setHits(null);
      return;
    }
    setSearching(true);
    try {
      const results = await searchKnowledge(query.trim(), projectId);
      setHits(results);
    } catch (err: any) {
      setError(err?.message || '检索失败');
    } finally {
      setSearching(false);
    }
  };

  const toggleSkill = async (skill: KnowledgeSkill) => {
    setSkills((prev) => prev.map((s) => s.id === skill.id ? { ...s, enabled: !s.enabled } : s));
    try {
      await updateSkill(skill.id, { enabled: !skill.enabled });
    } catch (err: any) {
      onNotify?.(err?.message || '更新失败');
      load();
    }
  };

  const submitSkill = async () => {
    setSkillBusy(true);
    try {
      await createSkill({
        name: skillForm.name,
        content: skillForm.content,
        kind: skillForm.kind,
        triggerKind: skillForm.triggerKind || null,
        roleKey: skillForm.roleKey || null,
        rules: parseRulesInput(skillForm.rulesText),
        status: 'published'
      });
      setSkillOpen(false);
      setSkillForm({ name: '', content: '', kind: 'style', triggerKind: '', roleKey: '', rulesText: '' });
      onNotify?.('技能已创建');
      load();
    } catch (err: any) {
      onNotify?.(err?.message || '创建失败');
    } finally {
      setSkillBusy(false);
    }
  };

  const extractFromSource = async () => {
    if (!extractSourceId) {
      onNotify?.('先选择一份资料');
      return;
    }
    setSkillBusy(true);
    try {
      const result = await extractSkill(extractSourceId, projectId || null);
      onNotify?.('已生成候选技能（草稿），请在列表里发布');
      setSkillOpen(false);
      load();
      return result;
    } catch (err: any) {
      if (err?.code === 'CONSENT_REQUIRED' && err?.details?.required) {
        setConsent(err.details);
        return null;
      }
      onNotify?.(err?.message || '抽取失败');
      return null;
    } finally {
      setSkillBusy(false);
    }
  };

  const removeSource = async (source: KnowledgeSource) => {
    if (!window.confirm(`删除「${source.name}」？片段也会一并删除。`)) return;
    try {
      await deleteKnowledgeSource(source.id);
      if (activeId === source.id) setActiveId(null);
      load();
    } catch (err: any) {
      onNotify?.(err?.message || '删除失败');
    }
  };

  return (
    <div style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <ScreenHeader
        title="知识库"
        desc="导入你自己的资料，切分成可检索的片段；技能可单独开关"
        actions={
          <>
            <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => setSkillOpen(true)}>
              新建技能
            </Button>
            <Button size="sm" variant="ghost" icon={<FolderInput size={14} />} onClick={() => setDirOpen(true)}>
              导入目录
            </Button>
            <Button size="sm" icon={<Upload size={14} />} loading={importing} onClick={() => fileRef.current?.click()}>
              导入资料
            </Button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md,.markdown,.html,.htm,.json,.csv"
              style={{ display: 'none' }}
              onChange={(e) => handleFiles(e.target.files)}
            />
          </>
        }
      />

      {error && (
        <div className="notice notice--warn" style={{ marginBottom: 12 }}>
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '340px 1fr', gap: 16, minHeight: 0, flex: 1 }}>
        <Card style={{ padding: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid var(--kb-line)' }}>
            <span className="kb-label">资料</span>
            <Chip>{sources.length}</Chip>
          </div>
          <div style={{ overflow: 'auto', padding: 6 }}>
            {loading && <div className="kb-caption" style={{ padding: 12 }}>加载中…</div>}
            {!loading && sources.length === 0 && (
              <div style={{ padding: 16 }}>
                <p className="kb-body" style={{ margin: 0, fontSize: 13 }}>还没有资料</p>
                <p className="kb-caption" style={{ marginTop: 4 }}>点右上角「导入资料」，支持 txt / md / html / json / csv。</p>
              </div>
            )}
            {sources.map((source) => (
              <button
                key={source.id}
                onClick={() => { setActiveId(source.id); setHits(null); }}
                className={`kb-row${source.id === activeId ? ' kb-row--active' : ''}`}
                style={{ height: 'auto', padding: '10px', alignItems: 'flex-start' }}
              >
                <FileText size={15} style={{ marginTop: 2, color: 'var(--kb-text-3)' }} />
                <span style={{ minWidth: 0, flex: 1, display: 'grid', gap: 4 }}>
                  <span className="kb-body" style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {source.name}
                  </span>
                  <span className="kb-caption">{source.chunkCount} 片段 · {fmtSize(source.sizeBytes)}</span>
                </span>
              </button>
            ))}
          </div>
        </Card>

        <div style={{ overflow: 'auto', display: 'grid', gap: 12, alignContent: 'start' }}>
          <Card>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="kb-input"
                style={{ flex: 1 }}
                placeholder="在资料里搜索，例如：品牌语调"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
              />
              <Button variant="tonal" icon={<Search size={14} />} loading={searching} onClick={runSearch}>检索</Button>
              {hits && (
                <Button variant="ghost" onClick={() => { setHits(null); setQuery(''); }}>清除</Button>
              )}
            </div>
          </Card>

          {hits ? (
            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="kb-label">检索结果</span>
                <Chip>{hits.length}</Chip>
              </div>
              {hits.length === 0 ? (
                <p className="kb-caption" style={{ margin: 0 }}>没有命中，换个关键词试试。</p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {hits.map((hit) => (
                    <div key={hit.id} style={{ padding: 10, borderRadius: 8, background: 'var(--kb-surface-2)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span className="kb-caption">来源 {hit.sourceName} · 片段 {hit.seq + 1}</span>
                        <button
                          className="kb-btn kb-btn--ghost kb-btn--sm"
                          style={{ height: 24, padding: '0 8px', marginLeft: 'auto' }}
                          onClick={() => { setActiveId(hit.sourceId); setHits(null); }}
                        >
                          查看来源
                        </button>
                      </div>
                      <div className="kb-body" style={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--kb-text-2)' }}>
                        {hit.content.slice(0, 220)}{hit.content.length > 220 ? '…' : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : detail ? (
            <>
              <Card>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <h3 className="kb-subtitle" style={{ margin: 0, fontSize: 15 }}>{detail.source.name}</h3>
                    <p className="kb-caption" style={{ marginTop: 4 }}>
                      {detail.source.chunkCount} 个片段 · {fmtSize(detail.source.sizeBytes)}
                    </p>
                  </div>
                  <Chip tone="ok" dot>已就绪</Chip>
                  <button
                    className="kb-icon-btn"
                    style={{ marginLeft: 'auto' }}
                    aria-label="删除来源"
                    onClick={() => removeSource(detail.source)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </Card>

              <Card>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span className="kb-label">关联图片</span>
                  <Chip>{detail.assets?.length || 0}</Chip>
                  <span className="kb-caption">引用原路径，不占存储</span>
                </div>
                {detail.assets && detail.assets.length > 0 ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
                    {detail.assets.map((asset) => (
                      <figure key={asset.id} style={{ margin: 0 }}>
                        <img
                          src={knowledgeAssetUrl(asset.id)}
                          alt={asset.caption || asset.name}
                          loading="lazy"
                          style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 8, background: 'var(--kb-surface-2)' }}
                        />
                        <figcaption className="kb-caption" style={{ marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {asset.caption || asset.name}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                ) : (
                  <p className="kb-caption" style={{ margin: 0 }}>这份笔记没有引用图片。</p>
                )}
              </Card>

              <Card>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span className="kb-label">片段</span>
                  <Chip>{detail.chunks.length}</Chip>
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {detail.chunks.map((chunk) => (
                    <div key={chunk.id} style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--kb-surface-2)' }}>
                      <div className="kb-caption" style={{ marginBottom: 4 }}>#{chunk.seq + 1}</div>
                      <div className="kb-body" style={{ fontSize: 12.5, lineHeight: 1.65, color: 'var(--kb-text-2)', whiteSpace: 'pre-wrap' }}>
                        {chunk.content.slice(0, 360)}{chunk.content.length > 360 ? '…' : ''}
                      </div>
                    </div>
                  ))}
                  {detail.chunks.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>这份资料没有可用片段。</p>}
                </div>
              </Card>
            </>
          ) : (
            <Card><p className="kb-caption" style={{ margin: 0 }}>从左侧选择一份资料查看片段，或在上方搜索。</p></Card>
          )}

          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span className="kb-label">技能</span>
              <span className="kb-caption">关闭后不参与生成</span>
            </div>
            {skills.length === 0 && <p className="kb-caption" style={{ margin: '6px 0 0' }}>还没有技能，可手动新建风格、清单或模板。</p>}
            {skills.map((skill) => (
              <div key={skill.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid var(--kb-line)' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="kb-body" style={{ fontSize: 13 }}>{skill.name}</div>
                  <div className="kb-caption">{skill.content.slice(0, 50)}{skill.content.length > 50 ? '…' : ''}</div>
                  <div className="kb-caption">
                    {skill.triggerKind || '通用'}
                    {skill.roleKey ? ` · ${skill.roleKey}` : ''}
                    {skill.status === 'draft' ? ' · 草稿' : ''}
                    {` · 使用 ${skill.usageCount || 0} / 通过 ${skill.passCount || 0}`}
                  </div>
                  {skill.status === 'draft' && !governanceEnabled && (
                    <button
                      className="kb-chip"
                      style={{ cursor: 'pointer', marginTop: 4, border: 0 }}
                      onClick={async () => {
                        try { await updateSkill(skill.id, { status: 'published' }); load(); } catch (err: any) { onNotify?.(err?.message || '发布失败'); }
                      }}
                    >
                      发布草稿
                    </button>
                  )}
                </div>
                <button
                  role="switch"
                  aria-checked={skill.enabled}
                  onClick={() => toggleSkill(skill)}
                  style={{
                    marginLeft: 'auto', width: 36, height: 20, borderRadius: 999, border: 0, cursor: 'pointer',
                    background: skill.enabled ? 'var(--kb-accent)' : 'var(--kb-surface-3)', position: 'relative'
                  }}
                >
                  <span style={{
                    position: 'absolute', top: 2, left: skill.enabled ? 18 : 2, width: 16, height: 16,
                    borderRadius: '50%', background: '#fff', transition: 'left 160ms'
                  }} />
                </button>
                <button
                  className="kb-icon-btn"
                  aria-label="删除技能"
                  onClick={async () => {
                    if (!window.confirm(`删除技能「${skill.name}」？`)) return;
                    try { await deleteSkill(skill.id); load(); } catch (err: any) { onNotify?.(err?.message || '删除失败'); }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </Card>
          {governanceEnabled && <SkillGovernancePanel skills={skills} onNotify={onNotify} onChanged={() => load()} focusSkillId={focusSkillId} focusNonce={focusNonce} />}
        </div>
      </div>

      <Dialog
        open={skillOpen}
        title="新建技能"
        onClose={() => setSkillOpen(false)}
        footer={<Button onClick={submitSkill} loading={skillBusy}>保存技能</Button>}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField
            label="名称"
            placeholder="例如：品牌语调：克制、不煽情"
            value={skillForm.name}
            onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })}
          />
          <label className="kb-field">
            <span className="kb-field__label">内容</span>
            <textarea
              className="kb-input"
              style={{ height: 120, padding: 10, resize: 'vertical', lineHeight: 1.6 }}
              placeholder="写下可复用的风格、清单或模板，生成时会作为约束"
              value={skillForm.content}
              onChange={(e) => setSkillForm({ ...skillForm, content: e.target.value })}
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <label className="kb-field">
              <span className="kb-field__label">类型</span>
              <select className="kb-input" value={skillForm.kind} onChange={(e) => setSkillForm({ ...skillForm, kind: e.target.value })}>
                <option value="style">风格</option>
                <option value="checklist">清单/规则</option>
                <option value="template">模板</option>
                <option value="fact">事实</option>
              </select>
            </label>
            <label className="kb-field">
              <span className="kb-field__label">绑定任务</span>
              <select className="kb-input" value={skillForm.triggerKind} onChange={(e) => setSkillForm({ ...skillForm, triggerKind: e.target.value })}>
                {TRIGGER_OPTIONS.map((o) => <option key={o} value={o}>{o || '通用'}</option>)}
              </select>
            </label>
            <label className="kb-field">
              <span className="kb-field__label">绑定角色</span>
              <select className="kb-input" value={skillForm.roleKey} onChange={(e) => setSkillForm({ ...skillForm, roleKey: e.target.value })}>
                {ROLE_OPTIONS.map((o) => <option key={o} value={o}>{o || '不限'}</option>)}
              </select>
            </label>
          </div>
          <label className="kb-field">
            <span className="kb-field__label">校验规则（每行一条：类型: 内容 | 失败提示）</span>
            <textarea
              className="kb-input"
              style={{ height: 80, padding: 10, resize: 'vertical', lineHeight: 1.5 }}
              placeholder={'contains: ### 核对 | 缺少核对说明\nregex: 建议值 | 缺少建议值标注'}
              value={skillForm.rulesText}
              onChange={(e) => setSkillForm({ ...skillForm, rulesText: e.target.value })}
            />
          </label>
          <div style={{ borderTop: '1px solid var(--kb-line)', paddingTop: 10 }}>
            <div className="kb-label" style={{ marginBottom: 6 }}>从资料抽取候选技能</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <select
                className="kb-input"
                style={{ flex: 1 }}
                value={extractSourceId || ''}
                onChange={(e) => setExtractSourceId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">选择资料…</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <Button size="sm" loading={skillBusy} onClick={extractFromSource}>抽取</Button>
            </div>
            <p className="kb-caption" style={{ margin: '6px 0 0' }}>抽取结果保存为草稿，需在列表点「发布草稿」。</p>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={dirOpen}
        title="导入本地目录"
        onClose={() => { if (!dirBusy) setDirOpen(false); }}
        footer={<Button onClick={startDirImport} loading={dirBusy}>开始导入</Button>}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField
            label="目录路径"
            value={dirPath}
            onChange={(e) => setDirPath(e.target.value)}
            hint="只允许白名单目录（默认 E:\\media）；单次最多处理 300 个新文件，可重复执行续跑"
          />
          {dirJob && (
            <div className="notice" style={{ display: 'grid', gap: 6 }}>
              <span>状态：{dirJob.status} · 进度 {dirJob.progress}%</span>
              {dirJob.output && (
                <span className="kb-caption">
                  已导入 {String((dirJob.output as any).imported ?? 0)} · 跳过 {String((dirJob.output as any).skipped ?? 0)} ·
                  失败 {String((dirJob.output as any).failed ?? 0)} · 关联图片 {String((dirJob.output as any).imagesLinked ?? 0)}
                </span>
              )}
            </div>
          )}
        </div>
      </Dialog>
      <ConsentDialog
        open={Boolean(consent)}
        details={consent}
        projectId={projectId || null}
        onClose={() => setConsent(null)}
        onGranted={() => {
          setConsent(null);
          onNotify?.('已记录同意，继续抽取');
          void extractFromSource();
        }}
      />
    </div>
  );
};

export default KnowledgeScreen;
