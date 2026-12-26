import React, { useEffect, useRef, useState } from 'react';
import { FileText, FolderInput, HardDrive, Search, Trash2, Upload, Plus, Image as ImageIcon } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Dialog from '../../ui/Dialog';
import IconButton from '../../ui/IconButton';
import Select from '../../ui/Select';
import Textarea from '../../ui/Textarea';
import TextField from '../../ui/TextField';
import { ScreenHeader } from './ScreenHeader';
import ConsentDialog from '../panels/ConsentDialog';
import SkillGovernancePanel from '../panels/SkillGovernancePanel';
import DesignLanguagePanel from '../panels/DesignLanguagePanel';
import { useStudioUi } from '../ui/theme';
import { TEXT } from './knowledgeText';
import { FILE_MAX_BYTES, FOLDER_MAX_FILES, importFolder } from './knowledgeFolderImport';
import { isDesktop } from '../../desktop/bridge';
import LocalSourceDialog from '../../desktop/LocalSourceDialog';
import {
  ConsentDetails,
  KnowledgeChunk,
  KnowledgeSearchHit,
  KnowledgeSkill,
  KnowledgeSource,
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
  uploadKnowledgeImages,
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
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [skills, setSkills] = useState<KnowledgeSkill[]>([]);
  const [governanceEnabled, setGovernanceEnabled] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{
    source: KnowledgeSource;
    chunks: KnowledgeChunk[];
    assets?: Array<{ id: number; name: string; mime: string; sizeBytes: number; caption: string | null }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<KnowledgeSearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [skillOpen, setSkillOpen] = useState(false);
  const [dirOpen, setDirOpen] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const [dirBusy, setDirBusy] = useState(false);
  const [dirStats, setDirStats] = useState<{ total: number; name: string } | null>(null);
  const dirFileRef = useRef<HTMLInputElement>(null);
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
      setError(err?.message || s.loadFailed);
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
      .catch((err: any) => setError(err?.message || s.sourceReadFailed));
  }, [activeId]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    setError('');
    let docOk = 0;
    let chars = 0;
    let imageCount = 0;
    const failed: string[] = [];
    const all = Array.from(files);
    // 图片单独一批上传（一个图集），图名即文件名；文档仍逐个解析
    const oversized = all.filter((f) => f.size > FILE_MAX_BYTES);
    oversized.forEach((f) => failed.push(`${f.name}（${zh ? '超过 100MB' : 'over 100MB'}）`));
    const usable = all.filter((f) => f.size <= FILE_MAX_BYTES);
    const images = usable.filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f.name));

    for (const file of usable) {
      if (images.includes(file)) continue;
      const name = file.name.toLowerCase();
      const supported = /\.(pdf|docx|txt|md|markdown|html|htm|json|csv)$/.test(name);
      if (!supported) {
        failed.push(`${file.name}（${s.unsupportedType}）`);
        continue;
      }
      setImportNote(zh ? `正在解析 ${file.name}…` : `Parsing ${file.name}…`);
      try {
        const result = /\.(pdf|docx)$/.test(name)
          ? await uploadKnowledgeFile(file, projectId)
          : await ingestKnowledge({ name: file.name, content: await file.text(), mime: file.type || undefined, projectId: projectId || undefined });
        if (!result || !result.id) throw new Error(s.importFailed);
        chars += Number((result as { chars?: number }).chars) || 0;
        docOk += 1;
      } catch (err: any) {
        failed.push(`${file.name}（${err?.message || s.importFailed}）`);
      }
    }

    if (images.length > 0) {
      setImportNote(zh ? `正在上传 ${images.length} 张图片…` : `Uploading ${images.length} image(s)…`);
      try {
        const result = await uploadKnowledgeImages(images, projectId);
        if (!result || !result.id) throw new Error(s.importFailed);
        imageCount = images.length;
      } catch (err: any) {
        failed.push(zh ? `${images.length} 张图片（${err?.message || s.importFailed}）` : `${images.length} image(s) (${err?.message || s.importFailed})`);
      }
    }

    setImporting(false);
    setImportNote('');
    if (fileRef.current) fileRef.current.value = '';
    if (docOk > 0 || imageCount > 0) {
      const parts: string[] = [];
      if (docOk > 0) {
        parts.push(docOk === 1 && chars > 0
          ? (zh ? `1 份资料（${chars.toLocaleString('zh-CN')} 字）` : `1 file (${chars.toLocaleString('en-US')} chars)`)
          : (zh ? `${docOk} 份资料` : `${docOk} file(s)`));
      }
      if (imageCount > 0) parts.push(zh ? `${imageCount} 张图片（图名取文件名）` : `${imageCount} image(s)`);
      onNotify?.((zh ? '已导入 ' : 'Imported ') + parts.join(' + '));
    }
    // 必须先刷新列表再写失败原因：load() 开头会清空 error，顺序反了提示会被吞掉
    await load();
    if (failed.length > 0) setError(failed.join(zh ? '；' : '; '));
  };

  const handleFolderPick = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const all = Array.from(fileList);
    const firstPath = (all[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    setDirStats({ total: all.length, name: firstPath.split('/')[0] || all[0].name });
    setDirBusy(true);
    setError('');
    setImportNote(zh ? `正在整理 ${all.length} 个文件…` : `Preparing ${all.length} file(s)…`);
    try {
      const result = await importFolder({ files: all, projectId, zh, onNote: setImportNote });
      setDirBusy(false);
      setImportNote('');
      const parts: string[] = [];
      if (result.docs > 0) parts.push(zh ? `${result.docs} 份资料` : `${result.docs} file(s)`);
      if (result.images > 0) parts.push(zh ? `${result.images} 张图片` : `${result.images} image(s)`);
      if (parts.length > 0) onNotify?.((zh ? '已导入 ' : 'Imported ') + parts.join(' + '));
      await load();
      if (result.failed.length > 0) setError(result.failed.slice(0, 12).join(zh ? '；' : '; '));
      else if (parts.length === 0) setError(zh ? '这个文件夹里没有可导入的文件' : 'No importable files in this folder');
    } catch (err: any) {
      setDirBusy(false);
      setImportNote('');
      setError(err?.message || s.importFailed);
    }
    if (dirFileRef.current) dirFileRef.current.value = '';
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
      setError(err?.message || s.searchFailed);
    } finally {
      setSearching(false);
    }
  };

  const toggleSkill = async (skill: KnowledgeSkill) => {
    setSkills((prev) => prev.map((s) => s.id === skill.id ? { ...s, enabled: !s.enabled } : s));
    try {
      await updateSkill(skill.id, { enabled: !skill.enabled });
    } catch (err: any) {
      onNotify?.(err?.message || s.updateFailed);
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
      onNotify?.(s.skillCreated);
      load();
    } catch (err: any) {
      onNotify?.(err?.message || s.createFailed);
    } finally {
      setSkillBusy(false);
    }
  };

  const extractFromSource = async () => {
    if (!extractSourceId) {
      onNotify?.(s.selectSourceFirst);
      return;
    }
    setSkillBusy(true);
    try {
      const result = await extractSkill(extractSourceId, projectId || null);
      onNotify?.(s.extractCreated);
      setSkillOpen(false);
      load();
      return result;
    } catch (err: any) {
      if (err?.code === 'CONSENT_REQUIRED' && err?.details?.required) {
        setConsent(err.details);
        return null;
      }
      onNotify?.(err?.message || s.extractFailed);
      return null;
    } finally {
      setSkillBusy(false);
    }
  };

  const removeSource = async (source: KnowledgeSource) => {
    if (!window.confirm(zh ? `删除「${source.name}」？${s.confirmDeleteSource}` : `Delete “${source.name}”? ${s.confirmDeleteSource}`)) return;
    try {
      await deleteKnowledgeSource(source.id);
      if (activeId === source.id) setActiveId(null);
      load();
    } catch (err: any) {
      onNotify?.(err?.message || s.deleteFailed);
    }
  };

  return (
    <div style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <ScreenHeader
        title={s.title}
        desc={s.desc}
        actions={
          <>
            <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => setSkillOpen(true)}>
              {s.newSkill}
            </Button>
            <Button size="sm" variant="ghost" icon={<FolderInput size={14} />} onClick={() => setDirOpen(true)}>
              {s.importDir}
            </Button>
            {isDesktop() && (
              <Button size="sm" variant="ghost" icon={<HardDrive size={14} />} onClick={() => setLocalOpen(true)}>
                {zh ? '本地素材库' : 'Local libraries'}
              </Button>
            )}
            <Button size="sm" icon={<Upload size={14} />} loading={importing} onClick={() => fileRef.current?.click()}>
              {s.importFiles}
            </Button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.docx,.txt,.md,.markdown,.html,.htm,.json,.csv"
              style={{ display: 'none' }}
              onChange={(e) => handleFiles(e.target.files)}
            />
          </>
        }
      />

      {importNote && (
        <div className="notice" style={{ marginBottom: 12 }}>
          <span>{importNote}</span>
        </div>
      )}

      {error && (
        <div className="notice notice--warn" style={{ marginBottom: 12 }}>
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '340px 1fr', gap: 16, minHeight: 0, flex: 1 }}>
        <Card style={{ padding: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid var(--kb-line)' }}>
            <span className="kb-label">{s.sources}</span>
            <Chip>{sources.length}</Chip>
          </div>
          <div style={{ overflow: 'auto', padding: 6 }}>
            {loading && <div className="kb-caption" style={{ padding: 12 }}>{s.loading}</div>}
            {!loading && sources.length === 0 && (
              <div style={{ padding: 16 }}>
                <p className="kb-body" style={{ margin: 0, fontSize: 13 }}>{s.noSources}</p>
                <p className="kb-caption" style={{ marginTop: 4 }}>{s.noSourcesHint}</p>
              </div>
            )}
            {sources.map((source) => (
              <button
                key={source.id}
                onClick={() => { setActiveId(source.id); setHits(null); }}
                className={`kb-row${source.id === activeId ? ' kb-row--active' : ''}`}
                style={{ height: 'auto', padding: '10px', alignItems: 'flex-start' }}
              >
                {source.kind === 'images'
                  ? <ImageIcon size={15} style={{ marginTop: 2, color: 'var(--kb-text-3)' }} />
                  : <FileText size={15} style={{ marginTop: 2, color: 'var(--kb-text-3)' }} />}
                <span style={{ minWidth: 0, flex: 1, display: 'grid', gap: 4 }}>
                  <span className="kb-body" style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {source.name}
                  </span>
                  <span className="kb-caption">
                    {source.kind === 'images' ? (zh ? '图集' : 'Image set') : `${source.chunkCount} ${s.chunksCount}`} · {fmtSize(source.sizeBytes)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Card>

        <div style={{ overflow: 'auto', display: 'grid', gap: 12, alignContent: 'start' }}>
          <Card>
            <div style={{ display: 'flex', gap: 8 }}>
              <TextField
                className="flex-1"
                placeholder={s.searchPlaceholder}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
              />
              <Button variant="tonal" icon={<Search size={14} />} loading={searching} onClick={runSearch}>{s.search}</Button>
              {hits && (
                <Button variant="ghost" onClick={() => { setHits(null); setQuery(''); }}>{s.clear}</Button>
              )}
            </div>
          </Card>

          {hits ? (
            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="kb-label">{s.results}</span>
                <Chip>{hits.length}</Chip>
              </div>
              {hits.length === 0 ? (
                <p className="kb-caption" style={{ margin: 0 }}>{s.noHits}</p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {hits.map((hit) => (
                    <div key={hit.id} style={{ padding: 10, borderRadius: 8, background: 'var(--kb-surface-2)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span className="kb-caption">{s.sourceLabel} {hit.sourceName} · {s.chunkLabel} {hit.seq + 1}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="ml-auto"
                          onClick={() => { setActiveId(hit.sourceId); setHits(null); }}
                        >
                          {s.openSource}
                        </Button>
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
                      {detail.source.kind === 'images'
                        ? `${zh ? '图集' : 'Image set'} · ${fmtSize(detail.source.sizeBytes)}`
                        : `${detail.source.chunkCount} ${s.chunksCount} · ${fmtSize(detail.source.sizeBytes)}`}
                    </p>
                  </div>
                  <Chip tone="ok" dot>{s.ready}</Chip>
                  <IconButton
                    className="ml-auto"
                    label={s.deleteSource}
                    onClick={() => removeSource(detail.source)}
                  >
                    <Trash2 size={15} />
                  </IconButton>
                </div>
              </Card>

              <Card>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span className="kb-label">{s.linkedImages}</span>
                  <Chip>{detail.assets?.length || 0}</Chip>
                  <span className="kb-caption">
                    {detail.source.kind === 'images' ? (zh ? '图名取文件名，供参考图挑选' : 'Captions come from file names') : s.linkedHint}
                  </span>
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
                  <p className="kb-caption" style={{ margin: 0 }}>{s.noLinkedImages}</p>
                )}
              </Card>

              {detail.source.kind !== 'images' && (
              <Card>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span className="kb-label">{s.chunks}</span>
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
                  {detail.chunks.length === 0 && <p className="kb-caption" style={{ margin: 0 }}>{s.noChunks}</p>}
                </div>
              </Card>
              )}
            </>
          ) : (
            <Card><p className="kb-caption" style={{ margin: 0 }}>{s.pickSource}</p></Card>
          )}

          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span className="kb-label">{s.skills}</span>
              <span className="kb-caption">{s.skillsHint}</span>
            </div>
            {skills.length === 0 && <p className="kb-caption" style={{ margin: '6px 0 0' }}>{s.noSkills}</p>}
            {skills.map((skill) => (
              <div key={skill.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid var(--kb-line)' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="kb-body" style={{ fontSize: 13 }}>{skill.name}</div>
                  <div className="kb-caption">{skill.content.slice(0, 50)}{skill.content.length > 50 ? '…' : ''}</div>
                  <div className="kb-caption">
                    {skill.triggerKind || s.general}
                    {skill.roleKey ? ` · ${skill.roleKey}` : ''}
                    {skill.status === 'draft' ? ` · ${s.draft}` : ''}
                    {` · ${s.usage} ${skill.usageCount || 0} / ${s.passed} ${skill.passCount || 0}`}
                  </div>
                  {skill.status === 'draft' && !governanceEnabled && (
                    <button
                      className="kb-chip"
                      style={{ cursor: 'pointer', marginTop: 4, border: 0 }}
                      onClick={async () => {
                        try { await updateSkill(skill.id, { status: 'published' }); load(); } catch (err: any) { onNotify?.(err?.message || s.publishFailed); }
                      }}
                    >
                      {s.publishDraft}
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
                <IconButton
                  label={s.deleteSkill}
                  onClick={async () => {
                    if (!window.confirm(zh ? `删除技能「${skill.name}」？` : `Delete skill “${skill.name}”?`)) return;
                    try { await deleteSkill(skill.id); load(); } catch (err: any) { onNotify?.(err?.message || s.deleteFailed); }
                  }}
                >
                  <Trash2 size={14} />
                </IconButton>
              </div>
            ))}
          </Card>
          <DesignLanguagePanel projectId={projectId || null} onNotify={onNotify} />
          {governanceEnabled && <SkillGovernancePanel skills={skills} onNotify={onNotify} onChanged={() => load()} focusSkillId={focusSkillId} focusNonce={focusNonce} />}
        </div>
      </div>

      <Dialog
        open={skillOpen}
        title={s.newSkillTitle}
        onClose={() => setSkillOpen(false)}
        footer={<Button onClick={submitSkill} loading={skillBusy}>{s.saveSkill}</Button>}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField
            label={s.nameLabel}
            placeholder={s.namePlaceholder}
            value={skillForm.name}
            onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })}
          />
          <Textarea
            label={s.contentLabel}
            style={{ height: 120, padding: 10, resize: 'vertical', lineHeight: 1.6 }}
            placeholder={s.contentPlaceholder}
            value={skillForm.content}
            onChange={(e) => setSkillForm({ ...skillForm, content: e.target.value })}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <Select label={s.kindLabel} value={skillForm.kind} onChange={(e) => setSkillForm({ ...skillForm, kind: e.target.value })}>
              <option value="style">{s.kindStyle}</option>
              <option value="checklist">{s.kindChecklist}</option>
              <option value="template">{s.kindTemplate}</option>
              <option value="fact">{s.kindFact}</option>
            </Select>
            <Select label={s.triggerLabel} value={skillForm.triggerKind} onChange={(e) => setSkillForm({ ...skillForm, triggerKind: e.target.value })}>
              {TRIGGER_OPTIONS.map((o) => <option key={o} value={o}>{o || s.triggerAny}</option>)}
            </Select>
            <Select label={s.roleLabel} value={skillForm.roleKey} onChange={(e) => setSkillForm({ ...skillForm, roleKey: e.target.value })}>
              {ROLE_OPTIONS.map((o) => <option key={o} value={o}>{o || s.roleAny}</option>)}
            </Select>
          </div>
          <Textarea
            label={s.rulesLabel}
            style={{ height: 80, padding: 10, resize: 'vertical', lineHeight: 1.5 }}
            placeholder={s.rulesPlaceholder}
            value={skillForm.rulesText}
            onChange={(e) => setSkillForm({ ...skillForm, rulesText: e.target.value })}
          />
          <div style={{ borderTop: '1px solid var(--kb-line)', paddingTop: 10 }}>
            <div className="kb-label" style={{ marginBottom: 6 }}>{s.extractTitle}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Select
                className="flex-1"
                value={extractSourceId || ''}
                onChange={(e) => setExtractSourceId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">{s.extractPlaceholder}</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              <Button size="sm" loading={skillBusy} onClick={extractFromSource}>{s.extractBtn}</Button>
            </div>
            <p className="kb-caption" style={{ margin: '6px 0 0' }}>{s.extractHint}</p>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={dirOpen}
        title={s.importDirTitle}
        onClose={() => { if (!dirBusy) setDirOpen(false); }}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <p className="kb-caption" style={{ margin: 0 }}>
            {zh
              ? `选择本机文件夹，图片自动压缩后上传（长边 1600、WebP），文档直接解析。支持 jpg/png/webp 与 pdf/docx/txt/md/csv；单次最多 ${FOLDER_MAX_FILES} 个文件，单个不超过 100MB。`
              : `Pick a local folder. Images are compressed before upload (max edge 1600, WebP); documents are parsed directly. Supports jpg/png/webp and pdf/docx/txt/md/csv; up to ${FOLDER_MAX_FILES} files, 100MB each.`}
          </p>
          <Button icon={<FolderInput size={14} />} loading={dirBusy} onClick={() => dirFileRef.current?.click()}>
            {zh ? '选择文件夹' : 'Choose folder'}
          </Button>
          <input
            ref={dirFileRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => handleFolderPick(e.target.files)}
          />
          {dirStats && (
            <p className="kb-caption" style={{ margin: 0 }}>
              {zh
                ? `已选择「${dirStats.name}」，共 ${dirStats.total} 个文件`
                : `Selected "${dirStats.name}", ${dirStats.total} file(s)`}
            </p>
          )}
          {importNote && <div className="notice"><span>{importNote}</span></div>}
        </div>
      </Dialog>

      <LocalSourceDialog
        open={localOpen}
        projectId={projectId ?? null}
        zh={zh}
        onClose={() => setLocalOpen(false)}
        onNotify={onNotify}
        onDone={() => { load(); }}
      />
      <ConsentDialog
        open={Boolean(consent)}
        details={consent}
        projectId={projectId || null}
        onClose={() => setConsent(null)}
        onGranted={() => {
          setConsent(null);
          onNotify?.(s.consentRecorded);
          void extractFromSource();
        }}
      />
    </div>
  );
};

export default KnowledgeScreen;
