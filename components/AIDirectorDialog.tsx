import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X, Loader2, Trash2, RefreshCw, Save } from 'lucide-react';
import { planScenes, createScene } from '../services/videoWorkbenchApi.ts';
import type { PlannedScene } from '../services/videoWorkbenchApi.ts';

/**
 * AI 导演小窗（先计划后付费）
 *
 * 根据创作大纲生成分镜草案，用户可修改提示词、删除、重新规划。
 * 只有点击「保存为分镜」才会写入分镜（状态 draft），不会创建视频任务，也不会产生视频费用。
 */

interface AIDirectorDialogProps {
  open: boolean;
  projectId: number | null;
  defaultOutline?: string;
  defaultStyle?: string;
  onClose: () => void;
  /** 保存成功后通知外层刷新分镜列表 */
  onSaved?: () => void;
}

const SCENE_COUNT_OPTIONS = [4, 5, 6, 8, 10, 12];

export const AIDirectorDialog: React.FC<AIDirectorDialogProps> = ({
  open,
  projectId,
  defaultOutline = '',
  defaultStyle = '',
  onClose,
  onSaved
}) => {
  const [outline, setOutline] = useState(defaultOutline);
  const [style, setStyle] = useState(defaultStyle);
  const [sceneCount, setSceneCount] = useState(6);
  const [drafts, setDrafts] = useState<PlannedScene[]>([]);
  const [planning, setPlanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [degraded, setDegraded] = useState(false);
  const [hasPlanned, setHasPlanned] = useState(false);

  // 每次打开时同步外部默认值并重置状态
  useEffect(() => {
    if (!open) return;
    setOutline(defaultOutline);
    setStyle(defaultStyle);
    setSceneCount(6);
    setDrafts([]);
    setError(null);
    setModelUsed(null);
    setDegraded(false);
    setHasPlanned(false);
  }, [open, defaultOutline, defaultStyle]);

  const totalCost = useMemo(
    () => Math.round(drafts.reduce((sum, s) => sum + (Number(s.estimatedCost) || 0), 0) * 10000) / 10000,
    [drafts]
  );

  if (!open) return null;

  const handlePlan = async () => {
    if (!projectId) {
      setError('请先选择或新建一个项目 / Select a project first');
      return;
    }
    const text = outline.trim();
    if (!text) {
      setError('请填写创作主题或大纲 / Outline is required');
      return;
    }
    setPlanning(true);
    setError(null);
    try {
      const result = await planScenes(projectId, { outline: text, style: style.trim() || undefined, sceneCount });
      setDrafts(result.scenes);
      setModelUsed(result.modelUsed);
      setDegraded(result.degraded);
      setHasPlanned(true);
    } catch (e) {
      setError((e as Error).message === 'UNAUTHORIZED' ? '登录已失效，请重新登录' : (e as Error).message);
    } finally {
      setPlanning(false);
    }
  };

  const handlePromptChange = (index: number, value: string) => {
    setDrafts((prev) => prev.map((s, i) => (i === index ? { ...s, prompt: value } : s)));
  };

  const handleRemove = (index: number) => {
    setDrafts((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    if (!projectId || drafts.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      // 逐条保存，保持顺序；状态默认 draft，不触发视频生成
      for (const scene of drafts) {
        await createScene(projectId, {
          title: scene.title,
          shotNote: scene.shotNote,
          prompt: scene.prompt,
          model: scene.model,
          params: scene.params,
          estimatedCost: scene.estimatedCost
        });
      }
      onSaved?.();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // 挂载到 body：避免被左栏的层叠上下文/画布层遮挡，导致点击和输入失效
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-[520px] max-h-[86vh] flex flex-col rounded-2xl border border-white/10 bg-[#16181d] shadow-2xl">
        {/* 头部 */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            <Sparkles size={15} className="text-blue-400" />
            <span className="text-sm font-semibold text-white/85">AI 导演 / AI Director</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 flex items-center justify-center rounded-lg text-white/35 hover:text-white/70 hover:bg-white/[0.06] transition-all"
            title="关闭 / Close"
          >
            <X size={14} />
          </button>
        </div>

        {/* 表单 */}
        <div className="px-4 py-3 space-y-3 overflow-y-auto">
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">
              创作主题 / 大纲 · Outline
            </label>
            <textarea
              value={outline}
              onChange={(e) => setOutline(e.target.value)}
              rows={4}
              placeholder="例如：清晨的海边，一位老人独自散步，回忆青春岁月…… / e.g. An old man walks by the sea at dawn, recalling his youth..."
              className="w-full resize-none bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-2 text-[12px] leading-relaxed text-white/80 placeholder-white/25 outline-none focus:border-blue-500/40"
            />
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1">
              <label className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">
                风格 / Style（可选）
              </label>
              <input
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                placeholder="写实 / 动画 / 赛博朋克……"
                className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-2 text-[12px] text-white/80 placeholder-white/25 outline-none focus:border-blue-500/40"
              />
            </div>
            <div className="w-[88px] space-y-1">
              <label className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">镜头数</label>
              <select
                value={sceneCount}
                onChange={(e) => setSceneCount(Number(e.target.value))}
                className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 py-2 text-[12px] text-white/80 outline-none focus:border-blue-500/40"
              >
                {SCENE_COUNT_OPTIONS.map((n) => (
                  <option key={n} value={n} className="bg-[#16181d]">{n}</option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePlan}
            disabled={planning}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-[12px] font-semibold text-blue-400 bg-blue-500/10 border border-blue-500/25 hover:bg-blue-500/20 disabled:opacity-40 transition-all"
          >
            {planning ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            {hasPlanned ? '重新规划 / Re-plan' : '生成分镜草案 / Plan scenes'}
          </button>

          {/* 草案列表 */}
          {hasPlanned && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">
                  分镜草案 / Draft ({drafts.length})
                </span>
                {degraded && (
                  <span className="text-[10px] text-amber-400/70">已降级为规则拆分</span>
                )}
                {!degraded && modelUsed && (
                  <span className="text-[10px] text-white/30">{modelUsed}</span>
                )}
              </div>

              {drafts.length === 0 && (
                <div className="py-5 text-center text-[11px] text-white/25 leading-relaxed">
                  没有草案，调整大纲后重试<br />No draft, try again with a new outline
                </div>
              )}

              {drafts.map((scene, index) => (
                <div key={index} className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-white/75 truncate">
                      {index + 1}. {scene.title}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] text-white/30">
                        {scene.params?.ratio || ''} · {scene.params?.duration || ''}s
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemove(index)}
                        className="p-0.5 text-white/25 hover:text-red-400"
                        title="删除 / Remove"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                  {scene.shotNote && (
                    <p className="text-[10px] text-white/40 leading-relaxed">{scene.shotNote}</p>
                  )}
                  <textarea
                    value={scene.prompt}
                    onChange={(e) => handlePromptChange(index, e.target.value)}
                    rows={2}
                    placeholder="提示词 / Prompt"
                    className="w-full resize-none bg-white/[0.03] border border-white/[0.07] rounded-md px-2 py-1.5 text-[11px] leading-relaxed text-white/70 placeholder-white/20 outline-none focus:border-blue-500/40"
                  />
                  <div className="text-right text-[10px] text-white/30">
                    预估 ¥{(Number(scene.estimatedCost) || 0).toFixed(4)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {error && <p className="text-[11px] text-amber-400/70 leading-relaxed">{error}</p>}
        </div>

        {/* 底部 */}
        <div className="px-4 py-3 border-t border-white/[0.06] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-white/45">
              共 <span className="text-white/80 font-semibold">{drafts.length}</span> 个镜头 · 预计总费用{' '}
              <span className="text-emerald-400 font-semibold">¥{totalCost.toFixed(4)}</span>
            </span>
            <span className="text-white/25">确认前不产生视频费用</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 rounded-lg text-[12px] font-semibold text-white/50 bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.07] transition-all"
            >
              取消 / Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || drafts.length === 0}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[12px] font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/25 hover:bg-emerald-500/20 disabled:opacity-40 transition-all"
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              保存为分镜 / Save
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default AIDirectorDialog;
