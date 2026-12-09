import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, FolderKanban, FolderOpen, Upload } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Dialog from '../../ui/Dialog';
import TextField from '../../ui/TextField';
import { ScreenHeader } from './ScreenHeader';
import {
  Project,
  createProject,
  fetchProject,
  fetchProjects,
  updateProject,
  analyzeProjectSite,
  importProjectDocs,
  browseProjectDirs,
  mkdirProjectDir,
  ProjectBrowse,
  uploadProjectMasterPlan
} from '../api/studioClient';

interface Props {
  activeProjectId?: number | null;
  onSetActiveProject?: (project: Project | null) => void;
  onNavigate?: (view: 'canvas' | 'knowledge' | 'tasks') => void;
  onNotify?: (msg: string) => void;
}

const ProjectsScreen: React.FC<Props> = ({ activeProjectId, onSetActiveProject, onNavigate, onNotify }) => {
  const [items, setItems] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', designConditions: '', rootPath: '' });
  const [conditions, setConditions] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<'create' | 'detail'>('create');
  const [picker, setPicker] = useState<ProjectBrowse | null>(null);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerInput, setPickerInput] = useState('');
  const [pickerError, setPickerError] = useState('');
  const [folderMode, setFolderMode] = useState(false);
  const [newFolder, setNewFolder] = useState('');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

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

  const submit = async () => {
    try {
      const { id } = await createProject(form);
      setOpen(false);
      setForm({ name: '', description: '', designConditions: '', rootPath: '' });
      onNotify?.('项目已创建');
      await load(id);
    } catch (err: any) {
      onNotify?.(err?.message || '创建失败');
    }
  };

  const saveConditions = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      await updateProject(detail.id, { designConditions: conditions });
      onNotify?.('设计条件已保存');
      setDetail({ ...detail, designConditions: conditions });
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
      onNotify?.('现状地形图已上传');
      const project = await fetchProject(detail.id);
      setDetail(project);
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
      onNotify?.(`地形图解读完成（${result.model}）`);
      setDetail(await fetchProject(detail.id));
    } catch (err: any) {
      onNotify?.(err?.message || '解读失败');
    } finally {
      setAnalyzing(false);
    }
  };

  const importDocs = async () => {
    if (!detail) return;
    setImporting(true);
    try {
      await importProjectDocs(detail.id);
      onNotify?.('已开始从项目目录导入资料，稍后刷新查看');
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

  const openPicker = async (target: 'create' | 'detail', startPath?: string | null) => {
    setPickerError('');
    setFolderMode(false);
    setPickerTarget(target);
    if (target === 'create') setOpen(false);
    setPickerOpen(true);
    setPickerLoading(true);
    try {
      const data = await browseProjectDirs(startPath || null);
      setPicker(data);
      setPickerInput(data.path || '');
    } catch (err: any) {
      setPickerError(err?.message || '目录读取失败');
    } finally {
      setPickerLoading(false);
    }
  };

  const navigatePicker = async (dirPath: string | null) => {
    if (!dirPath) return;
    setPickerLoading(true);
    try {
      const data = await browseProjectDirs(dirPath);
      setPicker(data);
      setPickerInput(data.path || '');
    } catch (err: any) {
      setPickerError(err?.message || '目录读取失败');
    } finally {
      setPickerLoading(false);
    }
  };

  const goToPath = async () => {
    if (!pickerInput.trim()) return;
    await navigatePicker(pickerInput.trim());
  };

  const makeFolder = async () => {
    if (!picker?.path || !newFolder.trim()) return;
    try {
      const result = await mkdirProjectDir(picker.path, newFolder.trim());
      setFolderMode(false);
      setNewFolder('');
      setPickerError('');
      onNotify?.('文件夹已创建');
      await navigatePicker(result.path);
    } catch (err: any) {
      setPickerError(err?.message || '新建文件夹失败');
    }
  };

  const choosePicker = async () => {
    if (!picker?.path) return;
    if (pickerTarget === 'create') {
      setForm((prev) => ({ ...prev, rootPath: picker.path as string }));
      setOpen(true);
    } else if (detail) {
      try {
        await updateProject(detail.id, { rootPath: picker.path });
        setDetail(await fetchProject(detail.id));
        onNotify?.('项目目录已更新');
      } catch (err: any) {
        onNotify?.(err?.message || '更新失败');
        return;
      }
    }
    setPickerOpen(false);
  };

  return (
    <div style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <ScreenHeader
        title="项目"
        desc="一个项目一套现状地形图与设计条件，任务单、知识与交付物都在项目里"
        actions={
          <Button size="sm" icon={<FolderKanban size={14} />} onClick={() => setOpen(true)}>
            新建项目
          </Button>
        }
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16, minHeight: 0, flex: 1 }}>
        <Card flush style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--kb-line)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="kb-label">项目列表</span>
            <Chip>{items.length}</Chip>
          </div>
          <div style={{ overflow: 'auto', padding: 6 }}>
            {loading && <div className="kb-caption" style={{ padding: 12 }}>加载中…</div>}
            {!loading && items.length === 0 && (
              <div style={{ padding: 16 }}>
                <p className="kb-body" style={{ margin: 0, fontSize: 13 }}>还没有项目</p>
                <p className="kb-caption" style={{ marginTop: 4 }}>新建一个，把现状地形图和设计条件放进来。</p>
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
                  <span className="kb-caption">任务单 {project.briefCount} · 资料 {project.sourceCount} · 交付 {project.deliverableCount}</span>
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
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  <Button
                    size="sm"
                    variant={detail.id === activeProjectId ? 'tonal' : 'ghost'}
                    onClick={() => {
                      onSetActiveProject?.(detail);
                      onNotify?.(detail.id === activeProjectId ? '已取消当前项目' : `当前项目：${detail.name}`);
                    }}
                  >
                    {detail.id === activeProjectId ? '取消当前项目' : '在项目中工作'}
                  </Button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 16, marginTop: 12 }}>
                <span className="kb-caption">任务单 {detail.briefCount}</span>
                <span className="kb-caption">资料 {detail.sourceCount}</span>
                <span className="kb-caption">交付物 {detail.deliverableCount}</span>
              </div>

              {detail.rootPath && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <span className="kb-caption">项目目录：{detail.rootPath}</span>
                  <Button size="sm" variant="ghost" loading={importing} style={{ height: 26 }} onClick={importDocs}>
                    从目录导入资料
                  </Button>
                  <Button size="sm" variant="ghost" style={{ height: 26 }} onClick={() => openPicker('detail', detail.rootPath)}>
                    更换目录
                  </Button>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <Button size="sm" variant="ghost" onClick={() => onNavigate?.('tasks')}>打开任务单</Button>
                <Button size="sm" variant="ghost" onClick={() => onNavigate?.('knowledge')}>打开知识库</Button>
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
                    打开现状地形图 PDF ↗
                  </a>
                ) : (
                  <img
                    src={detail.masterPlanUrl}
                    alt={detail.masterPlanName || '现状地形图'}
                    style={{ width: '100%', maxHeight: 460, objectFit: 'contain', background: 'var(--kb-surface-2)', borderRadius: 8 }}
                  />
                )
              ) : (
                <p className="kb-caption" style={{ margin: 0 }}>还没有现状地形图，支持 jpg / png / webp / pdf，单文件 ≤10MB；DWG 请先导出 PDF。</p>
              )}
              <p className="kb-caption" style={{ marginTop: 8 }}>
                「AI 解读」开发阶段优先使用 OpenRouter 免费识图模型（Nemotron VL），已在服务端配置即可用。
              </p>
            </Card>

            {detail.siteAnalysis && (
              <Card>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <span className="kb-label">场地解读</span>
                  {detail.siteAnalysisAt && (
                    <span className="kb-caption">{String(detail.siteAnalysisAt).slice(0, 16).replace('T', ' ')}</span>
                  )}
                  <Button size="sm" variant="ghost" style={{ marginLeft: 'auto', height: 26 }} onClick={applyAnalysis}>
                    写入设计条件
                  </Button>
                </div>
                <pre style={{
                  margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 12.5,
                  fontFamily: 'var(--kb-font)', color: 'var(--kb-text-2)'
                }}>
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
              <textarea
                className="kb-input"
                style={{ width: '100%', height: 180, padding: 10, resize: 'vertical', lineHeight: 1.7 }}
                placeholder="红线、退界、层高、面积、材料、预算、甲方偏好……"
                value={conditions}
                onChange={(e) => setConditions(e.target.value)}
              />
            </Card>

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
          !loading && <Card><p className="kb-caption" style={{ margin: 0 }}>左侧选择一个项目，或新建项目。</p></Card>
        )}
      </div>

      <Dialog
        open={pickerOpen}
        title="选择项目目录"
        onClose={() => setPickerOpen(false)}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setPickerOpen(false);
                if (pickerTarget === 'create') setOpen(true);
              }}
            >
              取消
            </Button>
            <Button onClick={choosePicker} disabled={!picker?.path}>选择此目录</Button>
          </>
        }
      >
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="kb-input"
              style={{ flex: 1, minWidth: 220 }}
              value={pickerInput}
              onChange={(e) => setPickerInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') goToPath(); }}
              placeholder="输入任意本地路径，例如 D:\项目\湖畔民宿"
            />
            <Button size="sm" variant="ghost" style={{ height: 26 }} onClick={goToPath}>前往</Button>
            <Button size="sm" variant="ghost" style={{ height: 26 }} onClick={() => { setFolderMode(true); setNewFolder(''); }}>新建文件夹</Button>
            {picker?.parent && (
              <Button size="sm" variant="ghost" style={{ height: 26 }} onClick={() => navigatePicker(picker.parent)}>
                上一级
              </Button>
            )}
          </div>

          {folderMode && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                className="kb-input"
                style={{ flex: 1 }}
                autoFocus
                value={newFolder}
                onChange={(e) => setNewFolder(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') makeFolder(); }}
                placeholder="新文件夹名称"
              />
              <Button size="sm" style={{ height: 30 }} onClick={makeFolder} disabled={!newFolder.trim()}>创建</Button>
              <Button size="sm" variant="ghost" style={{ height: 30 }} onClick={() => setFolderMode(false)}>取消</Button>
            </div>
          )}

          {picker?.roots && picker.roots.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {picker.roots.map((root) => (
                <button
                  key={root}
                  className={`kb-chip${picker.path === root ? ' kb-chip--accent' : ''}`}
                  style={{ cursor: 'pointer', border: 0, height: 26 }}
                  onClick={() => navigatePicker(root)}
                >
                  {root}
                </button>
              ))}
            </div>
          )}

          {pickerError && (
            <div className="notice notice--warn" style={{ fontSize: 12, display: 'grid', gap: 4 }}>
              <span>{pickerError}</span>
              {/404|未找到|失败/.test(pickerError) && (
                <span className="kb-caption">如果刚更新过代码，请关闭所有黑窗口，用「启动.bat」重新启动后端。</span>
              )}
            </div>
          )}

          <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid var(--kb-line)', borderRadius: 8 }}>
            {pickerLoading && <div className="kb-caption" style={{ padding: 12 }}>读取中…</div>}
            {!pickerLoading && picker?.dirs.length === 0 && (
              <div className="kb-caption" style={{ padding: 12 }}>没有子目录</div>
            )}
            {!pickerLoading && picker?.dirs.map((dir) => (
              <button
                key={dir.path}
                onClick={() => navigatePicker(dir.path)}
                className="kb-row"
                style={{ width: '100%', border: 0, borderRadius: 0, borderBottom: '1px solid var(--kb-line)', padding: '9px 12px', justifyContent: 'space-between' }}
              >
                <span className="kb-body" style={{ fontSize: 13 }}>{dir.name}</span>
                <span className="kb-caption">进入 ›</span>
              </button>
            ))}
          </div>
          <p className="kb-caption" style={{ margin: 0 }}>默认允许所有本地盘；如后端设置了 IMPORT_ROOTS，则只显示该范围内的目录。</p>
        </div>
      </Dialog>

      <Dialog open={open} title="新建项目" onClose={() => setOpen(false)} footer={<Button onClick={submit}>创建项目</Button>}>
        <div style={{ display: 'grid', gap: 12 }}>
          <TextField label="项目名称" placeholder="例如：湖畔民宿 · 招商提案" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextField label="一句话描述" placeholder="可选" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <TextField
                label="项目目录"
                placeholder="例如：D:\项目\湖畔民宿"
                value={form.rootPath}
                onChange={(e) => setForm({ ...form, rootPath: e.target.value })}
                hint="任意本地盘路径；可点「浏览」逐级选择或新建文件夹"
              />
            </div>
            <Button size="sm" variant="ghost" style={{ height: 34 }} onClick={() => openPicker('create', form.rootPath)}>
              浏览
            </Button>
          </div>
          <label className="kb-field">
            <span className="kb-field__label">设计条件（可稍后补充）</span>
            <textarea
              className="kb-input"
              style={{ height: 100, padding: 10, resize: 'vertical', lineHeight: 1.6 }}
              placeholder="红线、层高、面积、预算、材料偏好……"
              value={form.designConditions}
              onChange={(e) => setForm({ ...form, designConditions: e.target.value })}
            />
          </label>
        </div>
      </Dialog>
    </div>
  );
};

export default ProjectsScreen;
