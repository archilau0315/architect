import React, { useEffect, useState } from 'react';
import { Save, Loader2, Wand2, Check } from 'lucide-react';
import { updateScene } from '../../services/videoWorkbenchApi.ts';
import type { VideoScene } from '../../services/videoWorkbenchApi.ts';

interface SceneInspectorProps {
  projectId: number | null;
  scene: VideoScene | null;
  onLoadToGenerator: (scene: VideoScene) => void;
  onSaved: (scene: VideoScene) => void;
}

const STATUS_LABEL: Record<string, string> = {
  draft: '草稿 / Draft',
  ready: '就绪 / Ready',
  generating: '生成中 / Generating',
  succeeded: '已完成 / Done',
  failed: '失败 / Failed'
};

/** 右侧「属性」页签：编辑当前分镜标题与提示词，并可载入生成面板 */
export const SceneInspector: React.FC<SceneInspectorProps> = ({ projectId, scene, onLoadToGenerator, onSaved }) => {
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(scene?.title || '');
    setPrompt(scene?.prompt || '');
    setSavedAt(null);
    setError(null);
  }, [scene?.sceneId, scene?.version]);

  if (!scene || !projectId) {
    return (
      <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
        <span className="text-[11px] text-white/35">在画布或左侧列表选中分镜</span>
        <span className="text-[10px] text-white/20">Select a scene to inspect</span>
      </div>
    );
  }

  const dirty = title !== (scene.title || '') || prompt !== (scene.prompt || '');

  const handleSave = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await updateScene(projectId, scene.sceneId, { title: title.trim(), prompt });
      onSaved(saved);
      setSavedAt(Date.now());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">
          分镜属性 / Scene
        </span>
        <button
          type="button"
          onClick={() => onLoadToGenerator(scene)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] text-blue-300 bg-blue-500/15 border border-blue-500/25 hover:bg-blue-500/25"
          title="把该分镜载入生成面板"
        >
          <Wand2 size={10} />
          载入生成
        </button>
      </div>

      <div className="flex flex-wrap gap-1 text-[9px]">
        <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-white/40">
          {STATUS_LABEL[scene.status] || scene.status}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-white/40">{scene.model || '默认模型'}</span>
        <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-white/40">
          预估 ¥{Number(scene.estimatedCost || 0).toFixed(2)}
        </span>
        {scene.taskId && (
          <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-white/40 truncate max-w-[120px]" title={scene.taskId}>
            任务 {scene.taskId.slice(0, 8)}…
          </span>
        )}
      </div>

      <label className="block space-y-1">
        <span className="text-[10px] text-white/35">标题 / Title</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="镜头标题"
          className="w-full px-2 py-1.5 rounded-lg bg-black/30 border border-white/10 text-[11px] text-white/85 outline-none focus:border-blue-400/50"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[10px] text-white/35">提示词 / Prompt</span>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={7}
          placeholder="描述这一镜的画面、运镜与氛围"
          className="w-full px-2 py-1.5 rounded-lg bg-black/30 border border-white/10 text-[11px] leading-relaxed text-white/85 outline-none resize-y focus:border-blue-400/50"
        />
      </label>

      {error && <p className="text-[10px] text-red-400/90">{error}</p>}

      <div className="flex items-center justify-between pt-1">
        <span className="text-[9px] text-white/25">
          {savedAt ? '已保存 / Saved' : dirty ? '有未保存修改' : '无修改'}
        </span>
        <button
          type="button"
          onClick={handleSave}
          disabled={!dirty || saving}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] bg-blue-500/20 text-blue-200 border border-blue-500/30 hover:bg-blue-500/30 disabled:opacity-35 disabled:cursor-not-allowed"
        >
          {saving ? <Loader2 size={10} className="animate-spin" /> : savedAt ? <Check size={10} /> : <Save size={10} />}
          保存
        </button>
      </div>
    </div>
  );
};

export default SceneInspector;
