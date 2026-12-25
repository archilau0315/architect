import React, { useEffect, useRef, useState } from 'react';
import { FolderKanban, FolderOpen, Upload } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Dialog from '../../ui/Dialog';
import Textarea from '../../ui/Textarea';
import TextField from '../../ui/TextField';
import ProjectFolderDialog from '../panels/ProjectFolderDialog';
import MediaPanel from '../panels/MediaPanel';
import DesignBriefPanel from '../panels/DesignBriefPanel';
import DirectionsPanel from '../panels/DirectionsPanel';
import ConsentPanel from '../panels/ConsentPanel';
import DeliveryPanel from '../panels/DeliveryPanel';
import SourceGrantsPanel from '../panels/SourceGrantsPanel';
import ReviewWorkbenchPanel from '../panels/ReviewWorkbenchPanel';
import ProjectMembersPanel from '../panels/ProjectMembersPanel';
import StyleTagsPanel from '../panels/StyleTagsPanel';
import ArtifactsPanel from '../panels/ArtifactsPanel';
import ReportsPanel from '../panels/ReportsPanel';
import { ScreenHeader } from './ScreenHeader';
import { useStudioUi } from '../ui/theme';
import { TEXT } from './projectsText';
import {
  Project,
  analyzeProjectSite,
  createProject,
  fetchProject,
  fetchProjects,
  importProjectDocs,
  fetchProjectTemplates,
  ProjectTemplate,
  pickProjectFolder,
  openProjectFolder,
  updateProject,
  uploadProjectMasterPlan,
  uploadProjectSketch,
  analyzeProjectSketch,
  deleteProjectSketch,
  exportProjectPackage
} from '../api/studioClient';

interface Props {
  activeProjectId?: number | null;
  onSetActiveProject?: (project: Project | null) => void;
  onNavigate?: (view: 'canvas' | 'knowledge' | 'tasks') => void;
  onNotify?: (msg: string) => void;
}

type PickerTarget = 'create' | 'open' | 'detail';

const baseName = (dir: string, zh: boolean) => {
  const drive = String(dir).match(/^([A-Za-z]):[\\\\/]?$/);
  if (drive) return zh ? `${drive[1].toUpperCase()} 盘项目` : `${drive[1].toUpperCase()}: drive project`;
  return String(dir).split(/[\\\\/]/).filter(Boolean).pop() || (zh ? '未命名项目' : 'Untitled project');
};

const ProjectsScreen: React.FC<Props> = ({ activeProjectId, onSetActiveProject, onNavigate, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [items, setItems] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', rootPath: '', templateKey: '' });
  const [templates, setTemplates] = useState<ProjectTemplate[]>([]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>('create');
  const [pickerStart, setPickerStart] = useState<string | null>(null);
  const [nativeBusy, setNativeBusy] = useState(false);

  const [conditions, setConditions] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const sketchRef = useRef<HTMLInputElement>(null);
  const [sketchBusy, setSketchBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  const exportPackage = async () => {
    if (!detail) return;
    setExportBusy(true);
    try {
      const result = await exportProjectPackage(detail.id);
      onNotify?.(zh ? `已打包 ${result.files} 个文件` : `Packaged ${result.files} files`);
      window.open(result.url, '_blank');
    } catch (err: any) {
      onNotify?.(err?.message || s.exportFailed);
    } finally {
      setExportBusy(false);
    }
  };

  const load = async (preferId?: number) => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchProjects();
      setItems(list);
      const nextId = preferId || selectedId || list[0]?.id || null;
      setSelectedId(nextId);
      if (nextId) {
        const project = await fetchProject(nextId);
        setDetail(project);
        setConditions(project.designConditions || '');
      } else {
        setDetail(null);
      }
    } catch (err: any) {
      setError(err?.message || s.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    fetchProjectTemplates().then(setTemplates).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = async (id: number) => {
    setSelectedId(id);
    try {
      const project = await fetchProject(id);
      setDetail(project);
      setConditions(project.designConditions || '');
    } catch (err: any) {
      onNotify?.(err?.message || s.readFailed);
    }
  };

  const openCreate = (prefill?: { name?: string; rootPath?: string }) => {
    setForm({ name: prefill?.name || '', description: '', rootPath: prefill?.rootPath || '', templateKey: '' });
    setCreateOpen(true);
  };

  const openPicker = (target: PickerTarget, startPath?: string | null) => {
    setPickerTarget(target);
    setPickerStart(startPath || null);
    setPickerOpen(true);
  };

  const chooseNative = async (target: PickerTarget) => {
    setPickerTarget(target);
    setNativeBusy(true);
    onNotify?.(s.pickerOpened);
    try {
      const result = await pickProjectFolder();
      if (result.cancelled || !result.path) return;
      await handlePick(result.path);
    } catch (err: any) {
      onNotify?.(zh
        ? `系统选择框不可用（${err?.message || s.unknownError}），已改用应用内浏览`
        : `System picker unavailable (${err?.message || s.unknownError}). Using the in-app browser.`);
      openPicker(target, null);
    } finally {
      setNativeBusy(false);
    }
  };

  const handlePick = async (dirPath: string) => {
    setPickerOpen(false);
    if (pickerTarget === 'create') {
      setForm((prev) => ({ ...prev, rootPath: dirPath }));
      setCreateOpen(true);
      return;
    }
    if (pickerTarget === 'open') {
      setForm({ name: baseName(dirPath, zh), description: '', rootPath: dirPath, templateKey: '' });
      setCreateOpen(true);
      return;
    }
    if (detail) {
      try {
        await updateProject(detail.id, { rootPath: dirPath });
        setDetail(await fetchProject(detail.id));
        onNotify?.(s.folderUpdated);
      } catch (err: any) {
        onNotify?.(err?.message || s.updateFailed);
      }
    }
  };

  const submit = async () => {
    if (!form.name.trim()) {
      onNotify?.(s.nameRequired);
      return;
    }
    try {
      const { id } = await createProject({
        name: form.name.trim(),
        description: form.description,
        templateKey: form.templateKey || undefined,
        rootPath: form.rootPath || undefined
      });
      setCreateOpen(false);
      setForm({ name: '', description: '', rootPath: '', templateKey: '' });
      const project = await fetchProject(id);
      onSetActiveProject?.(project);
      onNotify?.(form.rootPath ? s.createdWithFolder : s.created);
      await load(id);
      onNavigate?.('canvas');
    } catch (err: any) {
      onNotify?.(err?.message || s.createFailed);
    }
  };

  const saveConditions = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      await updateProject(detail.id, { designConditions: conditions });
      setDetail({ ...detail, designConditions: conditions });
      onNotify?.(s.conditionsSaved);
    } catch (err: any) {
      onNotify?.(err?.message || s.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  const uploadPlan = async (files: FileList | null) => {
    if (!detail || !files || files.length === 0) return;
    setUploading(true);
    try {
      await uploadProjectMasterPlan(detail.id, files[0]);
      setDetail(await fetchProject(detail.id));
      onNotify?.(s.planUploaded);
    } catch (err: any) {
      onNotify?.(err?.message || s.uploadFailed);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const analyze = async () => {
    if (!detail) return;
    setAnalyzing(true);
    try {
      const result = await analyzeProjectSite(detail.id);
      setDetail(await fetchProject(detail.id));
      onNotify?.(zh ? `地形图解读完成（${result.model}）` : `Site plan analyzed (${result.model})`);
    } catch (err: any) {
      onNotify?.(err?.message || s.analyzeFailed);
    } finally {
      setAnalyzing(false);
    }
  };

  const uploadSketch = async (files: FileList | null) => {
    if (!detail || !files || files.length === 0) return;
    setSketchBusy(true);
    try {
      await uploadProjectSketch(detail.id, files[0]);
      setDetail(await fetchProject(detail.id));
      onNotify?.(s.sketchUploaded);
    } catch (err: any) {
      onNotify?.(err?.message || s.sketchUploadFailed);
    } finally {
      setSketchBusy(false);
      if (sketchRef.current) sketchRef.current.value = '';
    }
  };

  const analyzeSketchAt = async (index: number) => {
    if (!detail) return;
    setSketchBusy(true);
    try {
      const result = await analyzeProjectSketch(detail.id, index);
      setDetail(await fetchProject(detail.id));
      onNotify?.(zh ? `草图解读完成（${result.model}）` : `Sketch analyzed (${result.model})`);
    } catch (err: any) {
      onNotify?.(err?.message || s.sketchAnalyzeFailed);
    } finally {
      setSketchBusy(false);
    }
  };

  const removeSketchAt = async (index: number) => {
    if (!detail) return;
    if (!window.confirm(s.confirmDeleteSketch)) return;
    setSketchBusy(true);
    try {
      await deleteProjectSketch(detail.id, index);
      setDetail(await fetchProject(detail.id));
    } catch (err: any) {
      onNotify?.(err?.message || s.deleteFailed);
    } finally {
      setSketchBusy(false);
    }
  };

  const importDocs = async () => {
    if (!detail) return;
    setImporting(true);
    try {
      await importProjectDocs(detail.id);
      onNotify?.(s.importStarted);
    } catch (err: any) {
      onNotify?.(err?.message || s.importFailed);
    } finally {
      setImporting(false);
    }
  };

  const applyAnalysis = async () => {
    if (!detail?.siteAnalysis) return;
    const next = `${conditions}\n\n${s.analysisMarker}\n${detail.siteAnalysis}`.trim();
    setConditions(next);
    try {
      await updateProject(detail.id, { designConditions: next });
      onNotify?.(s.analysisWritten);
    } catch (err: any) {
      onNotify?.(err?.message || s.writeFailed);
    }
  };

  return (
    <div style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <ScreenHeader
        title={s.title}
        desc={s.desc}
        actions={
          <>
            <Button size="sm" variant="ghost" icon={<FolderOpen size={14} />} loading={nativeBusy} onClick={() => chooseNative('open')}>
              {s.openFolderBtn}
            </Button>
            <Button size="sm" icon={<FolderKanban size={14} />} onClick={() => openCreate()}>
              {s.newProject}
            </Button>
          </>
        }
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16, minHeight: 0, flex: 1 }}>
        <Card flush style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--kb-line)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="kb-label">{s.existing}</span>
            <Chip>{items.length}</Chip>
          </div>
          <div style={{ overflow: 'auto', padding: 6 }}>
            {loading && <div className="kb-caption" style={{ padding: 12 }}>{s.loading}</div>}
            {!loading && items.length === 0 && (
              <div style={{ padding: 16 }}>
                <p className="kb-body" style={{ margin: 0, fontSize: 13 }}>{s.noProjects}</p>
                <p className="kb-caption" style={{ marginTop: 4 }}>{s.noProjectsHint}</p>
              </div>
            )}
            {items.map((project) => (
              <button
                key={project.id}
                onClick={() => select(project.id)}
                className={`kb-row${project.id === selectedId ? ' kb-row--active' : ''}`}
                style={{ height: 'auto', padding: 10, alignItems: 'flex-start' }}
              >
                <FolderOpen size={15} style={{ marginTop: 2, color: 'var(--kb-text-3)' }} />
                <span style={{ minWidth: 0, flex: 1, display: 'grid', gap: 4 }}>
                  <span className="kb-body" style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name}</span>
                    {project.id === activeProjectId && <Chip tone="accent">{s.current}</Chip>}
                  </span>
                  <span className="kb-caption">
                    {zh
                      ? `任务单 ${project.briefCount} · 资料 ${project.sourceCount} · 交付 ${project.deliverableCount}`
                      : `${project.briefCount} briefs · ${project.sourceCount} sources · ${project.deliverableCount} deliverables`}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Card>

        {detail ? (
          <div style={{ overflow: 'auto', display: 'grid', gap: 12, alignContent: 'start' }}>
            <Card>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <h2 className="kb-title" style={{ margin: 0, fontSize: 20 }}>{detail.name}</h2>
                  <p className="kb-caption" style={{ marginTop: 4 }}>{detail.description || s.noDescription}</p>
                </div>
                  {detail.templateName && <Chip tone="accent" style={{ marginTop: 6 }}>{detail.templateName}</Chip>}
                <Button
                  size="sm"
                  variant={detail.id === activeProjectId ? 'tonal' : 'ghost'}
                  style={{ marginLeft: 'auto' }}
                  onClick={() => {
                    onSetActiveProject?.(detail);
                    onNotify?.(detail.id === activeProjectId
                      ? s.cancelCurrent
                      : (zh ? `当前项目：${detail.name}` : `Active project: ${detail.name}`));
                  }}
                >
                  {detail.id === activeProjectId ? s.cancelCurrent : s.workInProject}
                </Button>
              </div>

              <div style={{ display: 'flex', gap: 16, marginTop: 12 }}>
                <span className="kb-caption">{zh ? `任务单 ${detail.briefCount}` : `${detail.briefCount} briefs`}</span>
                <span className="kb-caption">{zh ? `资料 ${detail.sourceCount}` : `${detail.sourceCount} sources`}</span>
                <span className="kb-caption">{zh ? `交付物 ${detail.deliverableCount}` : `${detail.deliverableCount} deliverables`}</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                {detail.rootPath ? (
                  <>
                    <span className="kb-caption">{zh ? `本地文件夹：${detail.rootPath}` : `Local folder: ${detail.rootPath}`}</span>
                    <Button size="sm" variant="ghost" loading={importing} style={{ height: 26 }} onClick={importDocs}>
                      {s.importDocsBtn}
                    </Button>
                    <Button size="sm" variant="ghost" style={{ height: 26 }} loading={nativeBusy} onClick={() => chooseNative('detail')}>
                      {s.changeBtn}
                    </Button>
                    <Button size="sm" variant="ghost" style={{ height: 26 }} onClick={async () => { try { await openProjectFolder(detail.rootPath as string); } catch (err: any) { onNotify?.(err?.message || s.openFolderFailed); } }}>{s.openFolder}</Button>
                  </>
                ) : (
                  <>
                    <span className="kb-caption">{s.noLocalFolder}</span>
                    <Button size="sm" variant="ghost" style={{ height: 26 }} loading={nativeBusy} onClick={() => chooseNative('detail')}>
                      {s.chooseFolder}
                    </Button>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <Button size="sm" variant="ghost" onClick={() => onNavigate?.('tasks')}>{s.navTasks}</Button>
                <Button size="sm" variant="ghost" onClick={() => onNavigate?.('knowledge')}>{s.navKnowledge}</Button>
                <Button size="sm" variant="ghost" icon={<Upload size={13} />} loading={uploading} onClick={() => fileRef.current?.click()}>
                  {s.uploadPlanBtn}
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                  style={{ display: 'none' }}
                  onChange={(e) => uploadPlan(e.target.files)}
                />
                <Button size="sm" variant="ghost" loading={exportBusy} onClick={exportPackage}>
                  {s.exportPackageBtn}
                </Button>
              </div>
            </Card>

            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="kb-label">{s.sitePlanLabel}</span>
                {detail.masterPlanName && <span className="kb-caption">{detail.masterPlanName}</span>}
                {detail.masterPlanUrl && !detail.masterPlanMime?.includes('pdf') && (
                  <Button size="sm" variant="ghost" loading={analyzing} style={{ marginLeft: 'auto', height: 26 }} onClick={analyze}>
                    {s.aiAnalyze}
                  </Button>
                )}
              </div>
              {detail.masterPlanUrl ? (
                detail.masterPlanMime?.includes('pdf') ? (
                  <a href={detail.masterPlanUrl} target="_blank" rel="noreferrer" className="kb-body" style={{ fontSize: 13 }}>
                    {s.openPdf}
                  </a>
                ) : (
                  <img
                    src={detail.masterPlanUrl}
                    alt={detail.masterPlanName || s.sitePlanLabel}
                    style={{ width: '100%', maxHeight: 420, objectFit: 'contain', background: 'var(--kb-surface-2)', borderRadius: 8 }}
                  />
                )
              ) : (
                <p className="kb-caption" style={{ margin: 0 }}>{s.noSitePlan}</p>
              )}
            </Card>

            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="kb-label">{s.sketchTitle}</span>
                <span className="kb-caption">{s.sketchHint}</span>
                <Button size="sm" variant="ghost" loading={sketchBusy} style={{ marginLeft: 'auto', height: 26 }} onClick={() => sketchRef.current?.click()}>
                  {s.uploadSketchBtn}
                </Button>
                <input
                  ref={sketchRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp"
                  style={{ display: 'none' }}
                  onChange={(e) => uploadSketch(e.target.files)}
                />
              </div>
              {(!detail.sketches || detail.sketches.length === 0) && (
                <p className="kb-caption" style={{ margin: 0 }}>{s.noSketches}</p>
              )}
              {(detail.sketches || []).map((sketch, index) => (
                <div key={sketch.url} style={{ display: 'flex', gap: 12, padding: '10px 0', borderTop: '1px solid var(--kb-line)' }}>
                  <img
                    src={sketch.url}
                    alt={sketch.name}
                    style={{ width: 140, height: 100, objectFit: 'cover', borderRadius: 8, background: 'var(--kb-surface-2)', flexShrink: 0 }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="kb-body" style={{ fontSize: 13 }}>{sketch.name}</div>
                    <div className="kb-caption" style={{ maxHeight: 64, overflow: 'auto', whiteSpace: 'pre-wrap', marginTop: 4 }}>
                      {sketch.visionText || sketch.note || s.notAnalyzed}
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <Button size="sm" variant="ghost" loading={sketchBusy} style={{ height: 24, padding: '0 8px' }} onClick={() => analyzeSketchAt(index)}>
                        {s.aiAnalyze}
                      </Button>
                      <Button size="sm" variant="ghost" loading={sketchBusy} style={{ height: 24, padding: '0 8px' }} onClick={() => removeSketchAt(index)}>
                        {s.deleteBtn}
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </Card>

            <MediaPanel project={detail} onNotify={onNotify} />

            {detail.siteAnalysis && (
              <Card>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span className="kb-label">{s.siteAnalysisTitle}</span>
                  <Button size="sm" variant="ghost" style={{ marginLeft: 'auto', height: 26 }} onClick={applyAnalysis}>
                    {s.writeToConditions}
                  </Button>
                </div>
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 12.5, fontFamily: 'var(--kb-font)', color: 'var(--kb-text-2)' }}>
                  {detail.siteAnalysis}
                </pre>
              </Card>
            )}

            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span className="kb-label">{s.designConditions}</span>
                <Button size="sm" variant="ghost" loading={saving} style={{ marginLeft: 'auto', height: 26 }} onClick={saveConditions}>
                  {s.save}
                </Button>
              </div>
              <Textarea
                style={{ width: '100%', height: 150, padding: 10, resize: 'vertical', lineHeight: 1.7 }}
                placeholder={s.conditionsPlaceholder}
                value={conditions}
                onChange={(e) => setConditions(e.target.value)}
              />
            </Card>

            <div id="design-brief-panel">
              <DesignBriefPanel projectId={detail.id} onNotify={onNotify} />
            </div>

            <div id="directions-panel">
              <DirectionsPanel projectId={detail.id} onNotify={onNotify} />
            </div>

            <SourceGrantsPanel projectId={detail.id} rootPath={detail.rootPath} onNotify={onNotify} />

            <ProjectMembersPanel projectId={detail.id} onNotify={onNotify} />

            <ConsentPanel projectId={detail.id} onNotify={onNotify} />

            <div id="delivery-panel">
              <DeliveryPanel projectId={detail.id} onNotify={onNotify} />
            </div>

            <ReviewWorkbenchPanel projectId={detail.id} onNotify={onNotify} />

            <StyleTagsPanel projectId={detail.id} onNotify={onNotify} />

            <ArtifactsPanel projectId={detail.id} onNotify={onNotify} />

            <ReportsPanel projectId={detail.id} onNotify={onNotify} />

            {detail.recentBriefs && detail.recentBriefs.length > 0 && (
              <Card>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span className="kb-label">{s.recentBriefs}</span>
                </div>
                {detail.recentBriefs.map((brief) => (
                  <div key={brief.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--kb-line)' }}>
                    <span className="kb-body" style={{ fontSize: 13 }}>{brief.title}</span>
                    <Chip style={{ marginLeft: 'auto' }}>{brief.status}</Chip>
                  </div>
                ))}
              </Card>
            )}
          </div>
        ) : (
          !loading && (
            <Card>
              <p className="kb-body" style={{ margin: 0, fontSize: 14 }}>{s.noProjects}</p>
              <p className="kb-caption" style={{ marginTop: 6 }}>
                {s.emptyHint}
              </p>
            </Card>
          )
        )}
      </div>

      <Dialog
        open={createOpen}
        title={s.createDialogTitle}
        onClose={() => setCreateOpen(false)}
        footer={<Button onClick={submit}>{s.createAndEnter}</Button>}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField
            label={s.projectName}
            placeholder={s.namePlaceholder}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <div className="kb-field">
            <span className="kb-field__label">{s.industryTemplate}</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button className={'kb-chip' + (form.templateKey === '' ? ' kb-chip--accent' : '')} style={{ border: 0, height: 26, cursor: 'pointer' }} onClick={() => setForm({ ...form, templateKey: '' })}>{s.free}</button>
              {templates.map((tpl) => (
                <button key={tpl.key} title={tpl.desc} className={'kb-chip' + (form.templateKey === tpl.key ? ' kb-chip--accent' : '')} style={{ border: 0, height: 26, cursor: 'pointer' }} onClick={() => setForm({ ...form, templateKey: tpl.key })}>{tpl.name}</button>
              ))}
            </div>
            <span className="kb-field__hint">{s.templateHint}</span>
          </div>
          <TextField
            label={s.descriptionLabel}
            placeholder={s.descriptionPlaceholder}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <div className="kb-field">
            <span className="kb-field__label">{s.localFolderLabel}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="kb-body" style={{ flex: 1, fontSize: 12.5, color: form.rootPath ? 'var(--kb-text)' : 'var(--kb-text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {form.rootPath || s.notSelected}
              </span>
              <Button size="sm" variant="ghost" style={{ height: 28 }} loading={nativeBusy} onClick={() => chooseNative('create')}>
                {s.chooseFolder}
              </Button>
              {form.rootPath && (
                <Button size="sm" variant="ghost" style={{ height: 28 }} onClick={() => setForm({ ...form, rootPath: '' })}>{s.clear}</Button>
              )}
            </div>
            <span className="kb-field__hint">{s.folderHint}</span>
          </div>
        </div>
      </Dialog>

      <ProjectFolderDialog
        open={pickerOpen}
        initialPath={pickerStart}
        onClose={() => setPickerOpen(false)}
        onSelect={handlePick}
        onNotify={onNotify}
      />
    </div>
  );
};

export default ProjectsScreen;
