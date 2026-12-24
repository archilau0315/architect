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

const baseName = (dir: string) => {
  const drive = String(dir).match(/^([A-Za-z]):[\\\\/]?$/);
  if (drive) return `${drive[1].toUpperCase()} 盘项目`;
  return String(dir).split(/[\\\\/]/).filter(Boolean).pop() || '未命名项目';
};

const ProjectsScreen: React.FC<Props> = ({ activeProjectId, onSetActiveProject, onNavigate, onNotify }) => {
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
      onNotify?.(`已打包 ${result.files} 个文件`);
      window.open(result.url, '_blank');
    } catch (err: any) {
      onNotify?.(err?.message || '导出失败');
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
      setError(err?.message || '项目加载失败');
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
      onNotify?.(err?.message || '读取失败');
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
    onNotify?.('已打开系统选择框，若没看到请查看任务栏');
    try {
      const result = await pickProjectFolder();
      if (result.cancelled || !result.path) return;
      await handlePick(result.path);
    } catch (err: any) {
      onNotify?.(`系统选择框不可用（${err?.message || '未知错误'}），已改用应用内浏览`);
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
      setForm({ name: baseName(dirPath), description: '', rootPath: dirPath, templateKey: '' });
      setCreateOpen(true);
      return;
    }
    if (detail) {
      try {
        await updateProject(detail.id, { rootPath: dirPath });
        setDetail(await fetchProject(detail.id));
        onNotify?.('项目目录已更新');
      } catch (err: any) {
        onNotify?.(err?.message || '更新失败');
      }
    }
  };

  const submit = async () => {
    if (!form.name.trim()) {
      onNotify?.('请填写项目名称');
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
      onNotify?.(form.rootPath ? '项目已创建并关联本地文件夹' : '项目已创建');
      await load(id);
      onNavigate?.('canvas');
    } catch (err: any) {
      onNotify?.(err?.message || '创建失败');
    }
  };

  const saveConditions = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      await updateProject(detail.id, { designConditions: conditions });
      setDetail({ ...detail, designConditions: conditions });
      onNotify?.('设计条件已保存');
    } catch (err: any) {
      onNotify?.(err?.message || '保存失败');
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
      onNotify?.('现状地形图已上传');
    } catch (err: any) {
      onNotify?.(err?.message || '上传失败');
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
      onNotify?.(`地形图解读完成（${result.model}）`);
    } catch (err: any) {
      onNotify?.(err?.message || '解读失败');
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
      onNotify?.('草图已上传');
    } catch (err: any) {
      onNotify?.(err?.message || '草图上传失败');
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
      onNotify?.(`草图解读完成（${result.model}）`);
    } catch (err: any) {
      onNotify?.(err?.message || '草图解读失败');
    } finally {
      setSketchBusy(false);
    }
  };

  const removeSketchAt = async (index: number) => {
    if (!detail) return;
    if (!window.confirm('删除这张草图？')) return;
    setSketchBusy(true);
    try {
      await deleteProjectSketch(detail.id, index);
      setDetail(await fetchProject(detail.id));
    } catch (err: any) {
      onNotify?.(err?.message || '删除失败');
    } finally {
      setSketchBusy(false);
    }
  };

  const importDocs = async () => {
    if (!detail) return;
    setImporting(true);
    try {
      await importProjectDocs(detail.id);
      onNotify?.('已开始导入资料，稍后刷新查看');
    } catch (err: any) {
      onNotify?.(err?.message || '导入失败');
    } finally {
      setImporting(false);
    }
  };

  const applyAnalysis = async () => {
    if (!detail?.siteAnalysis) return;
    const next = `${conditions}\n\n【现状地形图解读】\n${detail.siteAnalysis}`.trim();
    setConditions(next);
    try {
      await updateProject(detail.id, { designConditions: next });
      onNotify?.('解读已写入设计条件');
    } catch (err: any) {
      onNotify?.(err?.message || '写入失败');
    }
  };

  return (
    <div style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <ScreenHeader
        title="项目"
        desc="新建项目，或直接打开一个已有文件夹"
        actions={
          <>
            <Button size="sm" variant="ghost" icon={<FolderOpen size={14} />} loading={nativeBusy} onClick={() => chooseNative('open')}>
              打开本地文件夹
            </Button>
            <Button size="sm" icon={<FolderKanban size={14} />} onClick={() => openCreate()}>
              新建项目
            </Button>
          </>
        }
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16, minHeight: 0, flex: 1 }}>
        <Card flush style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--kb-line)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="kb-label">已有项目</span>
            <Chip>{items.length}</Chip>
          </div>
          <div style={{ overflow: 'auto', padding: 6 }}>
            {loading && <div className="kb-caption" style={{ padding: 12 }}>加载中…</div>}
            {!loading && items.length === 0 && (
              <div style={{ padding: 16 }}>
                <p className="kb-body" style={{ margin: 0, fontSize: 13 }}>还没有项目</p>
                <p className="kb-caption" style={{ marginTop: 4 }}>新建一个，或打开已有文件夹。</p>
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
                    {project.id === activeProjectId && <Chip tone="accent">当前</Chip>}
                  </span>
                  <span className="kb-caption">
                    任务单 {project.briefCount} · 资料 {project.sourceCount} · 交付 {project.deliverableCount}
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
                  <p className="kb-caption" style={{ marginTop: 4 }}>{detail.description || '还没有项目描述'}</p>
                </div>
                  {detail.templateName && <Chip tone="accent" style={{ marginTop: 6 }}>{detail.templateName}</Chip>}
                <Button
                  size="sm"
                  variant={detail.id === activeProjectId ? 'tonal' : 'ghost'}
                  style={{ marginLeft: 'auto' }}
                  onClick={() => {
                    onSetActiveProject?.(detail);
                    onNotify?.(detail.id === activeProjectId ? '已取消当前项目' : `当前项目：${detail.name}`);
                  }}
                >
                  {detail.id === activeProjectId ? '取消当前项目' : '在项目中工作'}
                </Button>
              </div>

              <div style={{ display: 'flex', gap: 16, marginTop: 12 }}>
                <span className="kb-caption">任务单 {detail.briefCount}</span>
                <span className="kb-caption">资料 {detail.sourceCount}</span>
                <span className="kb-caption">交付物 {detail.deliverableCount}</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                {detail.rootPath ? (
                  <>
                    <span className="kb-caption">本地文件夹：{detail.rootPath}</span>
                    <Button size="sm" variant="ghost" loading={importing} style={{ height: 26 }} onClick={importDocs}>
                      导入资料
                    </Button>
                    <Button size="sm" variant="ghost" style={{ height: 26 }} loading={nativeBusy} onClick={() => chooseNative('detail')}>
                      更换
                    </Button>
                    <Button size="sm" variant="ghost" style={{ height: 26 }} onClick={async () => { try { await openProjectFolder(detail.rootPath as string); } catch (err: any) { onNotify?.(err?.message || '打开文件夹失败'); } }}>打开文件夹</Button>
                  </>
                ) : (
                  <>
                    <span className="kb-caption">未关联本地文件夹</span>
                    <Button size="sm" variant="ghost" style={{ height: 26 }} loading={nativeBusy} onClick={() => chooseNative('detail')}>
                      选择文件夹
                    </Button>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <Button size="sm" variant="ghost" onClick={() => onNavigate?.('tasks')}>任务单</Button>
                <Button size="sm" variant="ghost" onClick={() => onNavigate?.('knowledge')}>知识库</Button>
                <Button size="sm" variant="ghost" icon={<Upload size={13} />} loading={uploading} onClick={() => fileRef.current?.click()}>
                  上传现状地形图
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                  style={{ display: 'none' }}
                  onChange={(e) => uploadPlan(e.target.files)}
                />
                <Button size="sm" variant="ghost" loading={exportBusy} onClick={exportPackage}>
                  导出交付包
                </Button>
              </div>
            </Card>

            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="kb-label">现状地形图</span>
                {detail.masterPlanName && <span className="kb-caption">{detail.masterPlanName}</span>}
                {detail.masterPlanUrl && !detail.masterPlanMime?.includes('pdf') && (
                  <Button size="sm" variant="ghost" loading={analyzing} style={{ marginLeft: 'auto', height: 26 }} onClick={analyze}>
                    AI 解读
                  </Button>
                )}
              </div>
              {detail.masterPlanUrl ? (
                detail.masterPlanMime?.includes('pdf') ? (
                  <a href={detail.masterPlanUrl} target="_blank" rel="noreferrer" className="kb-body" style={{ fontSize: 13 }}>
                    打开地形图 PDF ↗
                  </a>
                ) : (
                  <img
                    src={detail.masterPlanUrl}
                    alt={detail.masterPlanName || '现状地形图'}
                    style={{ width: '100%', maxHeight: 420, objectFit: 'contain', background: 'var(--kb-surface-2)', borderRadius: 8 }}
                  />
                )
              ) : (
                <p className="kb-caption" style={{ margin: 0 }}>还没有现状地形图，支持 jpg / png / webp / pdf，单文件 ≤10MB。</p>
              )}
            </Card>

            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="kb-label">用户草图</span>
                <span className="kb-caption">手绘平面/剖面/体量/意向，可 AI 解读后参与生成</span>
                <Button size="sm" variant="ghost" loading={sketchBusy} style={{ marginLeft: 'auto', height: 26 }} onClick={() => sketchRef.current?.click()}>
                  上传草图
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
                <p className="kb-caption" style={{ margin: 0 }}>还没有草图，支持 jpg / png / webp，单文件 ≤10MB。</p>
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
                      {sketch.visionText || sketch.note || '未解读'}
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <Button size="sm" variant="ghost" loading={sketchBusy} style={{ height: 24, padding: '0 8px' }} onClick={() => analyzeSketchAt(index)}>
                        AI 解读
                      </Button>
                      <Button size="sm" variant="ghost" loading={sketchBusy} style={{ height: 24, padding: '0 8px' }} onClick={() => removeSketchAt(index)}>
                        删除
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
                  <span className="kb-label">场地解读</span>
                  <Button size="sm" variant="ghost" style={{ marginLeft: 'auto', height: 26 }} onClick={applyAnalysis}>
                    写入设计条件
                  </Button>
                </div>
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 12.5, fontFamily: 'var(--kb-font)', color: 'var(--kb-text-2)' }}>
                  {detail.siteAnalysis}
                </pre>
              </Card>
            )}

            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span className="kb-label">设计条件</span>
                <Button size="sm" variant="ghost" loading={saving} style={{ marginLeft: 'auto', height: 26 }} onClick={saveConditions}>
                  保存
                </Button>
              </div>
              <Textarea
                style={{ width: '100%', height: 150, padding: 10, resize: 'vertical', lineHeight: 1.7 }}
                placeholder="红线、退界、层高、面积、材料、预算、甲方偏好……"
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
                  <span className="kb-label">最近任务单</span>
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
              <p className="kb-body" style={{ margin: 0, fontSize: 14 }}>还没有项目</p>
              <p className="kb-caption" style={{ marginTop: 6 }}>
                点右上角「新建项目」只填名字即可；想直接读一个已有文件夹，点「打开本地文件夹」。
              </p>
            </Card>
          )
        )}
      </div>

      <Dialog
        open={createOpen}
        title="新建项目"
        onClose={() => setCreateOpen(false)}
        footer={<Button onClick={submit}>创建并进入</Button>}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField
            label="项目名称"
            placeholder="例如：湖畔民宿 · 招商提案"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <div className="kb-field">
            <span className="kb-field__label">行业模板（可选）</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button className={'kb-chip' + (form.templateKey === '' ? ' kb-chip--accent' : '')} style={{ border: 0, height: 26, cursor: 'pointer' }} onClick={() => setForm({ ...form, templateKey: '' })}>自由</button>
              {templates.map((tpl) => (
                <button key={tpl.key} title={tpl.desc} className={'kb-chip' + (form.templateKey === tpl.key ? ' kb-chip--accent' : '')} style={{ border: 0, height: 26, cursor: 'pointer' }} onClick={() => setForm({ ...form, templateKey: tpl.key })}>{tpl.name}</button>
              ))}
            </div>
            <span className="kb-field__hint">选模板后，任务单会按行业预置任务项；不选则走 AI 拆解。</span>
          </div>
          <TextField
            label="说明（可选）"
            placeholder="一句话说明"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <div className="kb-field">
            <span className="kb-field__label">本地文件夹（可选）</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="kb-body" style={{ flex: 1, fontSize: 12.5, color: form.rootPath ? 'var(--kb-text)' : 'var(--kb-text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {form.rootPath || '未选择'}
              </span>
              <Button size="sm" variant="ghost" style={{ height: 28 }} loading={nativeBusy} onClick={() => chooseNative('create')}>
                选择文件夹
              </Button>
              {form.rootPath && (
                <Button size="sm" variant="ghost" style={{ height: 28 }} onClick={() => setForm({ ...form, rootPath: '' })}>清除</Button>
              )}
            </div>
            <span className="kb-field__hint">选中后，项目里的任务单与知识资料都会关联到这个文件夹。</span>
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
