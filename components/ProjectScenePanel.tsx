import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, ChevronUp, ChevronDown, Trash2, Film, Loader2, FolderPlus, Save, Sparkles, Layers } from 'lucide-react';
import { listProjects, createProject, listScenes, createScene, deleteScene, reorderScenes, updateScene } from '../services/videoWorkbenchApi.ts';
import type { VideoProject, VideoScene } from '../services/videoWorkbenchApi.ts';
import AIDirectorDialog from './AIDirectorDialog.tsx';

/**
 * 左侧「项目 / 分镜」栏（P1-B）
 * 只负责项目与分镜的浏览、创建、排序与选择；点击分镜把提示词交给主工作台。
 */

export interface SceneDraft {
  prompt: string;
  model: string;
  params: Record<string, unknown>;
}

interface ProjectScenePanelProps {
  onUseScene?: (scene: VideoScene) => void;
  onProjectChange?: (projectId: number | null) => void;
  onSceneChange?: (scene: VideoScene | null) => void;
  /** 读取生成面板当前的提示词/模型/参数，用于保存到分镜 */
  getDraft?: () => SceneDraft | null;
  /** 递增时重新拉取当前项目的分镜（保留选中项） */
  refreshKey?: number;
  /** 打开批量导出弹窗（多个项目各生成一条成片） */
  onBatchExport?: () => void;
  /** 外部（画布）选中的分镜 ID，用于同步左侧高亮；不传则完全由本栏自管 */
  externalSelectedSceneId?: number | null;
}

export const ProjectScenePanel: React.FC<ProjectScenePanelProps> = ({ onUseScene, onProjectChange, onSceneChange, getDraft, refreshKey = 0, externalSelectedSceneId, onBatchExport }) => {
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [scenes, setScenes] = useState<VideoScene[]>([]);
  const [selectedSceneId, setSelectedSceneId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [showDirector, setShowDirector] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);

  const callbacksRef = useRef({ onProjectChange, onSceneChange });
  const prevProjectRef = useRef<number | null>(null);
  useEffect(() => { callbacksRef.current = { onProjectChange, onSceneChange }; });

  // 画布选中分镜时同步左侧高亮
  useEffect(() => {
    if (externalSelectedSceneId === undefined) return;
    setSelectedSceneId((prev) => (prev === externalSelectedSceneId ? prev : externalSelectedSceneId));
  }, [externalSelectedSceneId]);

  // 首次加载项目
  useEffect(() => {
    const controller = new AbortController();
    listProjects(controller.signal).then((list) => {
      if (controller.signal.aborted) return;
      setProjects(list);
      if (list.length > 0) setProjectId(list[0].projectId);
    });
    return () => controller.abort();
  }, []);

  // 项目切换 / 外部刷新 → 拉分镜；仅项目变化时清空选中项
  useEffect(() => {
    const projectChanged = prevProjectRef.current !== projectId;
    prevProjectRef.current = projectId;
    callbacksRef.current.onProjectChange?.(projectId);
    if (projectChanged) {
      setSelectedSceneId(null);
      setScenes([]);
    }
    if (!projectId) return;
    const controller = new AbortController();
    setLoading(true);
    listScenes(projectId, controller.signal)
      .then((list) => { if (!controller.signal.aborted) setScenes(list); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [projectId, refreshKey, localRefresh]);

  // 选中的分镜通知父级（用于资产面板）
  useEffect(() => {
    const scene = scenes.find((s) => s.sceneId === selectedSceneId) || null;
    callbacksRef.current.onSceneChange?.(scene);
  }, [selectedSceneId, scenes]);

  const handleCreateProject = async () => {
    const name = newProjectName.trim();
    if (!name || busy) return;
    setBusy(true);
    setError(null);
    try {
      const project = await createProject({ name });
      setProjects((prev) => [project, ...prev]);
      setProjectId(project.projectId);
      setShowNewProject(false);
      setNewProjectName('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateScene = async () => {
    if (!projectId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const scene = await createScene(projectId, { title: `镜头 ${scenes.length + 1}` });
      setScenes((prev) => [...prev, scene]);
      setSelectedSceneId(scene.sceneId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteScene = async (e: React.MouseEvent, sceneId: number) => {
    e.stopPropagation();
    if (!projectId || busy) return;
    setBusy(true);
    try {
      await deleteScene(projectId, sceneId);
      setScenes((prev) => prev.filter((s) => s.sceneId !== sceneId));
      if (selectedSceneId === sceneId) setSelectedSceneId(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (e: React.MouseEvent, index: number, direction: -1 | 1) => {
    e.stopPropagation();
    if (!projectId || busy) return;
    const target = index + direction;
    if (target < 0 || target >= scenes.length) return;
    const reordered = [...scenes];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setScenes(reordered);
    setBusy(true);
    try {
      const saved = await reorderScenes(projectId, reordered.map((s) => s.sceneId));
      if (saved.length > 0) setScenes(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDraft = async (e: React.MouseEvent, scene: VideoScene) => {
    e.stopPropagation();
    const draft = getDraft?.();
    if (!draft || !projectId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await updateScene(projectId, scene.sceneId, {
        prompt: draft.prompt,
        model: draft.model,
        params: draft.params
      });
      setScenes((prev) => prev.map((s) => (s.sceneId === saved.sceneId ? saved : s)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSelectScene = useCallback((scene: VideoScene) => {
    setSelectedSceneId(scene.sceneId);
    onUseScene?.(scene);
  }, [onUseScene]);

  return (
    <div className="bg-white/[0.03] rounded-2xl border border-white/[0.06] p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">项目 / Projects</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setShowDirector(true)}
            disabled={!projectId}
            className="w-6 h-6 flex items-center justify-center rounded-lg text-white/30 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-30"
            title="AI 导演 / AI Director"
          >
            <Sparkles size={13} />
          </button>
          <button
            type="button"
            onClick={() => setShowNewProject((v) => !v)}
            className="w-6 h-6 flex items-center justify-center rounded-lg text-white/30 hover:text-blue-400 hover:bg-blue-500/10 transition-all"
            title="新建项目 / New project"
          >
            <FolderPlus size={13} />
          </button>
        </div>
      </div>

      {showNewProject && (
        <div className="flex items-center gap-1.5">
          <input
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleCreateProject(); }}
            placeholder="项目名称 / Name"
            className="flex-1 min-w-0 bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[11px] text-white/80 placeholder-white/25 outline-none focus:border-blue-500/40"
          />
          <button
            type="button"
            onClick={handleCreateProject}
            disabled={busy || !newProjectName.trim()}
            className="shrink-0 px-2 py-1.5 rounded-lg text-[10px] font-semibold text-blue-400 bg-blue-500/10 border border-blue-500/25 hover:bg-blue-500/20 disabled:opacity-40"
          >
            建
          </button>
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <select
          value={projectId ?? ''}
          onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : null)}
          className="flex-1 min-w-0 bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[11px] text-white/80 outline-none focus:border-blue-500/40"
        >
          {projects.length === 0 && <option value="">暂无项目 / No projects</option>}
          {projects.map((p) => (
            <option key={p.projectId} value={p.projectId} className="bg-[#16181d]">{p.name}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={onBatchExport}
          disabled={projects.length === 0}
          className="shrink-0 w-6 h-6 flex items-center justify-center rounded-lg text-white/30 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-30"
          title="批量导出 / Batch export"
          aria-label="批量导出多个项目"
        >
          <Layers size={13} />
        </button>
      </div>

      <div className="flex items-center justify-between pt-1">
        <span className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">分镜 / Scenes</span>
        <button
          type="button"
          onClick={handleCreateScene}
          disabled={!projectId || busy}
          className="w-6 h-6 flex items-center justify-center rounded-lg text-white/30 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all disabled:opacity-40"
          title="新建分镜 / New scene"
        >
          <Plus size={13} />
        </button>
      </div>

      <div className="space-y-1.5 max-h-[46vh] overflow-y-auto pr-0.5">
        {loading && (
          <div className="py-6 flex items-center justify-center text-white/25"><Loader2 size={14} className="animate-spin" /></div>
        )}
        {!loading && scenes.length === 0 && (
          <div className="py-6 text-center text-[10px] text-white/25 leading-relaxed">
            暂无分镜<br />No scenes yet
          </div>
        )}
        {!loading && scenes.map((scene, index) => {
          const active = scene.sceneId === selectedSceneId;
          return (
            <div
              key={scene.sceneId}
              onClick={() => handleSelectScene(scene)}
              className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-lg cursor-pointer border transition-all ${
                active
                  ? 'bg-blue-500/12 border-blue-500/30'
                  : 'bg-white/[0.02] border-white/[0.05] hover:bg-white/[0.05]'
              }`}
            >
              <Film size={12} className={active ? 'text-blue-400' : 'text-white/25'} />
              <span className={`flex-1 min-w-0 truncate text-[11px] ${active ? 'text-white/90' : 'text-white/60'}`}>
                {scene.title || `镜头 ${index + 1}`}
              </span>
              <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={(e) => handleMove(e, index, -1)}
                  disabled={index === 0 || busy}
                  className="p-0.5 text-white/25 hover:text-white/70 disabled:opacity-20"
                  title="上移"
                >
                  <ChevronUp size={12} />
                </button>
                <button
                  type="button"
                  onClick={(e) => handleMove(e, index, 1)}
                  disabled={index === scenes.length - 1 || busy}
                  className="p-0.5 text-white/25 hover:text-white/70 disabled:opacity-20"
                  title="下移"
                >
                  <ChevronDown size={12} />
                </button>
                <button
                  type="button"
                  onClick={(e) => handleSaveDraft(e, scene)}
                  disabled={busy}
                  className="p-0.5 text-white/25 hover:text-emerald-400 disabled:opacity-20"
                  title="保存当前参数 / Save current"
                >
                  <Save size={12} />
                </button>
                <button
                  type="button"
                  onClick={(e) => handleDeleteScene(e, scene.sceneId)}
                  className="p-0.5 text-white/25 hover:text-red-400"
                  title="删除"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {error && <p className="text-[10px] text-amber-400/60 leading-relaxed">{error}</p>}

      <AIDirectorDialog
        open={showDirector}
        projectId={projectId}
        defaultOutline={projects.find((p) => p.projectId === projectId)?.outline || ''}
        defaultStyle={projects.find((p) => p.projectId === projectId)?.style || ''}
        onClose={() => setShowDirector(false)}
        onSaved={() => setLocalRefresh((v) => v + 1)}
      />
    </div>
  );
};

export default ProjectScenePanel;
