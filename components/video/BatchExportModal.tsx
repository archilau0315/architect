import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { listProjects, listScenes } from '../../services/videoWorkbenchApi';
import type { VideoProject } from '../../services/videoWorkbenchApi';
import { createMergeJob, DEFAULT_EXPORT_SPEC, getExportUsage } from '../../services/videoExportService';
import type { ExportSpec, ExportUsage } from '../../services/videoExportService';
import { getVideoTask, isSucceededStatus } from '../../services/videoTaskApi';
import { ASPECTS, BITRATES, RESOLUTIONS, TRANSITIONS, optionClass } from './ExportOptionsModal';

/**
 * 批量导出（P1-3）：一次为多个项目各生成一条成片。
 * 仅应用规格（分辨率/比例/码率/转场），不带音乐/字幕/封面/片头尾；
 * 每个项目可导出的分镜须 ≥2，单次最多 5 个项目，配额按次扣减。
 */

const MAX_PROJECTS = 5;

interface BatchExportModalProps {
  canNoWatermark: boolean;
  onClose: () => void;
  /** ok 为已提交项目数，failed 为成片不足或提交失败的项目数，jobIds 为已提交任务 ID */
  onSubmitted: (ok: number, failed: number, jobIds: string[]) => void;
}

interface ProjectRow {
  project: VideoProject;
  total: number;
  exportable: number;
}

export const BatchExportModal: React.FC<BatchExportModalProps> = ({ canNoWatermark, onClose, onSubmitted }) => {
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [spec, setSpec] = useState<ExportSpec>(DEFAULT_EXPORT_SPEC);
  const [usage, setUsage] = useState<ExportUsage | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  // 加载项目与可导出分镜数（taskId 非空即视为已关联成片）
  useEffect(() => {
    let alive = true;
    void (async () => {
      const projects = await listProjects();
      const next = await Promise.all(projects.map(async (project) => {
        const scenes = await listScenes(project.projectId);
        return {
          project,
          total: scenes.length,
          exportable: scenes.filter((scene) => Boolean(scene.taskId)).length
        };
      }));
      if (alive) {
        setRows(next);
        setLoading(false);
      }
    })();
    getExportUsage().then((next) => { if (alive) setUsage(next); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const patchSpec = (patch: Partial<ExportSpec>) => setSpec((prev) => ({ ...prev, ...patch }));

  const toggleProject = (projectId: number) => {
    if (submitting) return;
    if (selected.has(projectId)) {
      const next = new Set(selected);
      next.delete(projectId);
      setSelected(next);
      setHint(null);
      return;
    }
    if (selected.size >= MAX_PROJECTS) {
      setHint(`单次最多导出 ${MAX_PROJECTS} 个项目 / Up to ${MAX_PROJECTS} projects`);
      return;
    }
    const next = new Set(selected);
    next.add(projectId);
    setSelected(next);
    setHint(null);
  };

  // 逐个项目解析可播放成片并提交队列；单个失败不影响其他项目
  const handleSubmit = async (watermark: boolean) => {
    if (submitting || selected.size === 0) return;
    setSubmitting(true);
    setHint(null);
    let ok = 0;
    const failures: string[] = [];
    const jobIds: string[] = [];
    for (const row of rows.filter((item) => selected.has(item.project.projectId))) {
      try {
        const scenes = await listScenes(row.project.projectId);
        const taskIds = scenes
          .filter((scene) => Boolean(scene.taskId))
          .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0))
          .map((scene) => scene.taskId as string);
        const tasks = (await Promise.all(taskIds.map((id) => getVideoTask(id).catch(() => null))))
          .filter((task) => Boolean(task && isSucceededStatus(task.status) && task.resultUrl));
        if (tasks.length < 2) {
          failures.push(`${row.project.name}：可用成片不足 2 段`);
          continue;
        }
        const job = await createMergeJob({
          urls: tasks.map((task) => task!.resultUrl as string),
          watermark,
          spec
        });
        jobIds.push(job.jobId);
        ok += 1;
      } catch (error) {
        failures.push(`${row.project.name}：${error instanceof Error ? error.message : String(error)}`);
      }
    }
    setSubmitting(false);
    if (ok === 0) {
      setHint(failures.join('；') || '提交失败 / Submit failed');
      return;
    }
    onSubmitted(ok, failures.length, jobIds);
  };

  const disableSubmit = submitting || selected.size === 0;

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="批量导出 / Batch export"
    >
      <div className="vw-panel w-full max-w-md max-h-[86vh] overflow-y-auto custom-scrollbar rounded-2xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[13px] font-semibold text-white/90">批量导出 / Batch export</p>
            <p className="text-[10px] text-white/35 mt-0.5">
              每个项目生成一条成片，最多 {MAX_PROJECTS} 个 / One video per project, up to {MAX_PROJECTS}
            </p>
          </div>
          <span className="text-[10px] text-white/40 shrink-0">
            {usage ? `今日剩余 ${usage.remaining}/${usage.limit} 次` : '配额读取中…'}
          </span>
        </div>

        <div className="space-y-1.5 max-h-[32vh] overflow-y-auto custom-scrollbar pr-0.5">
          {loading && (
            <div className="py-6 flex items-center justify-center text-white/25"><Loader2 size={14} className="animate-spin" /></div>
          )}
          {!loading && rows.length === 0 && (
            <p className="py-6 text-center text-[10px] text-white/25">暂无项目 / No projects</p>
          )}
          {!loading && rows.map((row) => {
            const enabled = row.exportable >= 2;
            const active = selected.has(row.project.projectId);
            return (
              <button
                key={row.project.projectId}
                type="button"
                disabled={!enabled || submitting}
                onClick={() => toggleProject(row.project.projectId)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg border text-left transition-all ${
                  active ? 'bg-blue-500/12 border-blue-500/30' : 'bg-white/[0.02] border-white/[0.05]'
                } ${enabled ? 'hover:bg-white/[0.05]' : 'opacity-40 cursor-not-allowed'}`}
              >
                <span className={`w-3.5 h-3.5 shrink-0 rounded border flex items-center justify-center ${
                  active ? 'bg-blue-500 border-blue-400' : 'border-white/25'
                }`}>
                  {active && <span className="text-[8px] font-bold text-white leading-none">✓</span>}
                </span>
                <span className="flex-1 min-w-0 truncate text-[11px] text-white/75">{row.project.name}</span>
                <span className="shrink-0 text-[9px] text-white/35">
                  {enabled ? `可导出 ${row.exportable} 段` : `仅 ${row.exportable} 段 · 需 ≥2`}
                </span>
              </button>
            );
          })}
        </div>

        {/* 分辨率 */}
        <div className="space-y-1.5">
          <p className="text-[10px] text-white/40">分辨率 / Resolution</p>
          <div className="flex flex-wrap gap-1.5">
            {RESOLUTIONS.map((item) => {
              const disabled = item.value === '1080p' && !canNoWatermark;
              return (
                <button
                  key={item.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => patchSpec({ resolution: item.value })}
                  className={`${optionClass(spec.resolution === item.value)} ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                  title={disabled ? '升级会员后可导出 1080P / Upgrade for 1080P' : item.label}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 画面比例 */}
        <div className="space-y-1.5">
          <p className="text-[10px] text-white/40">画面比例 / Aspect</p>
          <div className="flex flex-wrap gap-1.5">
            {ASPECTS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => patchSpec({ aspect: item.value })}
                className={optionClass(spec.aspect === item.value)}
                title={item.en}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* 码率 */}
        <div className="space-y-1.5">
          <p className="text-[10px] text-white/40">码率 / Bitrate</p>
          <div className="flex flex-wrap gap-1.5">
            {BITRATES.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => patchSpec({ bitrate: item.value })}
                className={optionClass(spec.bitrate === item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* 转场 */}
        <div className="space-y-1.5">
          <p className="text-[10px] text-white/40">转场 / Transition</p>
          <div className="flex flex-wrap gap-1.5">
            {TRANSITIONS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => patchSpec({ transition: item.value })}
                className={optionClass(spec.transition === item.value)}
                title={item.en}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <p className="text-[10px] leading-relaxed text-white/40">
          已选 {selected.size} 个项目。批量导出仅应用规格，不含音乐/字幕/封面/片头尾。
          <br />
          {selected.size} selected. Specs only — no music, subtitles, cover or intro/outro.
        </p>

        {canNoWatermark ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => { void handleSubmit(true); }}
              disabled={disableSubmit}
              className="px-3 py-2 rounded-xl text-[11px] font-semibold bg-white/[0.06] text-white/80 hover:bg-white/[0.1] border border-white/10 disabled:opacity-40"
            >
              {submitting ? '提交中…' : '带水印'}
              <br />
              <span className="text-[9px] font-normal text-white/40">{submitting ? 'Submitting' : 'With watermark'}</span>
            </button>
            <button
              type="button"
              onClick={() => { void handleSubmit(false); }}
              disabled={disableSubmit}
              className="px-3 py-2 rounded-xl text-[11px] font-semibold bg-blue-500/20 text-blue-200 hover:bg-blue-500/30 border border-blue-400/30 disabled:opacity-40"
            >
              {submitting ? '提交中…' : '无水印'}
              <br />
              <span className="text-[9px] font-normal text-blue-200/60">{submitting ? 'Submitting' : 'No watermark'}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => { void handleSubmit(true); }}
            disabled={disableSubmit}
            className="w-full px-3 py-2 rounded-xl text-[11px] font-semibold bg-blue-500/20 text-blue-200 hover:bg-blue-500/30 border border-blue-400/30 disabled:opacity-40"
          >
            {submitting ? '提交中… / Submitting' : '开始导出（含水印）'}
            <br />
            <span className="text-[9px] font-normal text-blue-200/60">Start export (with watermark)</span>
          </button>
        )}

        {hint && <p className="text-[10px] text-amber-300/90 break-words">{hint}</p>}

        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="w-full px-3 py-1.5 rounded-lg text-[10px] text-white/40 hover:text-white/70 hover:bg-white/[0.06] disabled:opacity-40"
        >
          取消 / Cancel
        </button>
      </div>
    </div>
  );
};

export default BatchExportModal;
