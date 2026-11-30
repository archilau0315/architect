import React, { useEffect, useState } from 'react';
import { EdgeTemplatePanel } from './EdgeTemplatePanel.tsx';
import {
  DEFAULT_EXPORT_SPEC,
  downloadMergeCover,
  downloadMergeJob,
  getExportStats,
  getExportUsage,
  listExportJobs,
  saveVideoBlob,
  uploadBgm,
  uploadCover,
  uploadEdge,
  uploadSubtitle
} from '../../services/videoExportService';
import type {
  ExportAspect,
  ExportBgm,
  ExportBgmRequest,
  ExportCover,
  ExportCoverRequest,
  ExportEdge,
  ExportEdgeRequest,
  ExportResolution,
  ExportSpec,
  ExportStats,
  ExportSubtitle,
  ExportSubtitleRequest,
  ExportTransition,
  ExportUsage,
  MergeJob
} from '../../services/videoExportService';

/**
 * 导出设置弹窗（P1）：分辨率/比例/码率 + 当日配额 + 最近导出记录。
 * 仅扩展弹窗内容，复用原有水印选择逻辑，不影响画布布局。
 */
interface ExportOptionsModalProps {
  /** 本次待拼接的片段数 */
  clipCount: number;
  /** 是否拥有无水印 + 1080P 权限 */
  canNoWatermark: boolean;
  /** 确认导出：spec 为规格，watermark 为是否带水印，bgm/subtitle/cover/intro/outro 为可选项 */
  onConfirm: (options: {
    watermark: boolean;
    spec: ExportSpec;
    bgm: ExportBgmRequest | null;
    subtitle: ExportSubtitleRequest | null;
    cover: ExportCoverRequest | null;
    intro: ExportEdgeRequest | null;
    outro: ExportEdgeRequest | null;
  }) => void;
  onCancel: () => void;
  /** 重试历史任务（由父组件接管轮询） */
  onRetry: (jobId: string) => void;
  /** 仅展示导出记录（批量导出提交后打开），隐藏规格与上传区 */
  historyOnly?: boolean;
}

export const RESOLUTIONS: { value: ExportResolution; label: string }[] = [
  { value: '720p', label: '720P' },
  { value: '1080p', label: '1080P' }
];

export const ASPECTS: { value: ExportAspect; label: string; en: string }[] = [
  { value: '16:9', label: '横屏 16:9', en: 'Landscape' },
  { value: '9:16', label: '竖屏 9:16', en: 'Portrait' },
  { value: '1:1', label: '方形 1:1', en: 'Square' }
];

export const BITRATES: { value: number; label: string }[] = [
  { value: 2500, label: '标准 2.5M' },
  { value: 4000, label: '高清 4M' },
  { value: 6000, label: '超清 6M' }
];

export const TRANSITIONS: { value: ExportTransition; label: string; en: string }[] = [
  { value: 'none', label: '无转场', en: 'None' },
  { value: 'fade', label: '淡入淡出', en: 'Fade' },
  { value: 'dissolve', label: '叠化', en: 'Dissolve' }
];

const STATUS_LABEL: Record<string, string> = {
  queued: '排队中 / Queued',
  processing: '处理中 / Processing',
  done: '已完成 / Done',
  failed: '失败 / Failed',
  cancelled: '已取消 / Cancelled'
};

export const optionClass = (active: boolean) =>
  `px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
    active
      ? 'bg-blue-500/20 text-blue-200 border-blue-400/40'
      : 'bg-white/[0.04] text-white/60 border-white/10 hover:bg-white/[0.08]'
  }`;

export const ExportOptionsModal: React.FC<ExportOptionsModalProps> = ({
  clipCount,
  canNoWatermark,
  onConfirm,
  onCancel,
  onRetry,
  historyOnly = false
}) => {
  const [spec, setSpec] = useState<ExportSpec>(DEFAULT_EXPORT_SPEC);
  const [usage, setUsage] = useState<ExportUsage | null>(null);
  const [stats, setStats] = useState<ExportStats | null>(null);
  const [history, setHistory] = useState<MergeJob[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [bgm, setBgm] = useState<ExportBgm | null>(null);
  const [bgmVolume, setBgmVolume] = useState(30);
  const [bgmUploading, setBgmUploading] = useState(false);
  const [bgmHint, setBgmHint] = useState<string | null>(null);
  const [subtitle, setSubtitle] = useState<ExportSubtitle | null>(null);
  const [subtitleUploading, setSubtitleUploading] = useState(false);
  const [subtitleHint, setSubtitleHint] = useState<string | null>(null);
  const [cover, setCover] = useState<ExportCover | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverHint, setCoverHint] = useState<string | null>(null);
  const [coverBusyId, setCoverBusyId] = useState<string | null>(null);
  const [intro, setIntro] = useState<ExportEdge | null>(null);
  const [outro, setOutro] = useState<ExportEdge | null>(null);
  const [edgeUploading, setEdgeUploading] = useState<'intro' | 'outro' | null>(null);
  const [edgeHint, setEdgeHint] = useState<string | null>(null);
  const [edgeTemplateOpen, setEdgeTemplateOpen] = useState(false);
  const [edgeTemplateKind, setEdgeTemplateKind] = useState<'intro' | 'outro'>('intro');

  useEffect(() => {
    let alive = true;
    void Promise.all([
      getExportUsage().catch(() => null),
      getExportStats().catch(() => null),
      listExportJobs(historyOnly ? 10 : 6).catch(() => [] as MergeJob[])
    ]).then(([nextUsage, nextStats, nextHistory]) => {
      if (!alive) return;
      setUsage(nextUsage);
      setStats(nextStats);
      setHistory(nextHistory);
      setLoadingHistory(false);
    });
    return () => { alive = false; };
  }, [historyOnly]);

  const patchSpec = (patch: Partial<ExportSpec>) => setSpec((prev) => ({ ...prev, ...patch }));

  const handleDownload = async (jobId: string) => {
    setBusyId(jobId);
    setHint(null);
    try {
      const blob = await downloadMergeJob(jobId);
      saveVideoBlob(blob, `Architect_Sequence_${Date.now()}.mp4`);
    } catch (error) {
      setHint(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId(null);
    }
  };

  const can1080p = canNoWatermark;
  const bgmPayload: ExportBgmRequest | null = bgm ? { id: bgm.id, volume: bgmVolume } : null;
  const subtitlePayload: ExportSubtitleRequest | null = subtitle ? { id: subtitle.id } : null;
  const coverPayload: ExportCoverRequest | null = cover ? { id: cover.id } : null;
  const introPayload: ExportEdgeRequest | null = intro ? { id: intro.id } : null;
  const outroPayload: ExportEdgeRequest | null = outro ? { id: outro.id } : null;
  const uploading = bgmUploading || subtitleUploading || coverUploading || Boolean(edgeUploading);

  // 选择背景音乐：先上传拿到 id，再随任务提交；仅支持 mp3/m4a/wav
  const handlePickBgm = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setBgmHint('音乐不能超过 20MB / BGM must be under 20MB');
      return;
    }
    setBgmUploading(true);
    setBgmHint(null);
    try {
      setBgm(await uploadBgm(file));
    } catch (error) {
      setBgmHint(error instanceof Error ? error.message : String(error));
    } finally {
      setBgmUploading(false);
    }
  };

  // 选择字幕：读取 SRT 文本后上传，仅支持 .srt
  const handlePickSubtitle = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/\.srt$/i.test(file.name)) {
      setSubtitleHint('仅支持 .srt 文件 / SRT only');
      return;
    }
    if (file.size > 512 * 1024) {
      setSubtitleHint('字幕不能超过 512KB / Subtitle must be under 512KB');
      return;
    }
    setSubtitleUploading(true);
    setSubtitleHint(null);
    try {
      const text = await file.text();
      setSubtitle(await uploadSubtitle(file.name, text));
    } catch (error) {
      setSubtitleHint(error instanceof Error ? error.message : String(error));
    } finally {
      setSubtitleUploading(false);
    }
  };

  // 选择封面：支持 jpg/png/webp，不选则由成片首帧自动生成
  const handlePickCover = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/\.(jpe?g|png|webp)$/i.test(file.name)) {
      setCoverHint('仅支持 jpg / png / webp');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setCoverHint('封面不能超过 5MB / Cover must be under 5MB');
      return;
    }
    setCoverUploading(true);
    setCoverHint(null);
    try {
      setCover(await uploadCover(file));
    } catch (error) {
      setCoverHint(error instanceof Error ? error.message : String(error));
    } finally {
      setCoverUploading(false);
    }
  };

  // 下载历史任务的封面图片
  const handleDownloadCover = async (jobId: string) => {
    setCoverBusyId(jobId);
    setHint(null);
    try {
      const blob = await downloadMergeCover(jobId);
      saveVideoBlob(blob, `Architect_Cover_${Date.now()}.jpg`);
    } catch (error) {
      setHint(error instanceof Error ? error.message : String(error));
    } finally {
      setCoverBusyId(null);
    }
  };

  // 选择片头/片尾：mp4/mov/m4v/webm，≤30MB，时长由后端校验（≤15 秒）
  const handlePickEdge = async (kind: 'intro' | 'outro', event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/\.(mp4|mov|m4v|webm)$/i.test(file.name)) {
      setEdgeHint('仅支持 mp4 / mov / m4v / webm');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setEdgeHint('片头片尾不能超过 30MB / Must be under 30MB');
      return;
    }
    setEdgeUploading(kind);
    setEdgeHint(null);
    try {
      const uploaded = await uploadEdge(file);
      if (kind === 'intro') setIntro(uploaded);
      else setOutro(uploaded);
    } catch (error) {
      setEdgeHint(error instanceof Error ? error.message : String(error));
    } finally {
      setEdgeUploading(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="导出设置 / Export options"
    >
      <div className="vw-panel w-full max-w-md max-h-[86vh] overflow-y-auto custom-scrollbar rounded-2xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[13px] font-semibold text-white/90">{historyOnly ? '导出记录 / Export history' : '导出设置 / Export options'}</p>
          <span className="text-[10px] text-white/40 shrink-0">
            {usage ? `今日剩余 ${usage.remaining}/${usage.limit} 次` : '配额读取中…'}
          </span>
        </div>

        <div className={historyOnly ? 'hidden' : 'space-y-3'}>
        {/* 分辨率 */}
        <div className="space-y-1.5">
          <p className="text-[10px] text-white/40">分辨率 / Resolution</p>
          <div className="flex flex-wrap gap-1.5">
            {RESOLUTIONS.map((item) => {
              const disabled = item.value === '1080p' && !can1080p;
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

        {/* 转场（默认无，兼容现有成片） */}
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

        {/* 字幕（可选，SRT 烧录） */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-white/40">字幕 / Subtitles</p>
            <span className="text-[9px] text-white/30 shrink-0">srt · ≤512KB</span>
          </div>
          <div className="flex items-center gap-2">
            <label
              className={`${optionClass(Boolean(subtitle))} cursor-pointer shrink-0 ${
                subtitleUploading ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              {subtitleUploading ? '上传中… / Uploading' : subtitle ? '更换 / Replace' : '选择字幕 / Choose'}
              <input
                type="file"
                accept=".srt"
                className="hidden"
                onChange={(event) => { void handlePickSubtitle(event); }}
              />
            </label>
            {subtitle ? (
              <>
                <span className="text-[10px] text-white/60 truncate flex-1" title={subtitle.name}>{subtitle.name}</span>
                <button
                  type="button"
                  onClick={() => { setSubtitle(null); setSubtitleHint(null); }}
                  className="shrink-0 text-[10px] text-white/40 hover:text-white/70 px-1.5 py-0.5"
                >
                  移除 / Remove
                </button>
              </>
            ) : (
              <span className="text-[10px] text-white/30">不添加 / None</span>
            )}
          </div>
          {subtitleHint && <p className="text-[10px] text-amber-300/90 break-words">{subtitleHint}</p>}
          {subtitle && (
            <p className="text-[9px] leading-relaxed text-white/30">
              底部居中白字黑边，时间轴按成片自动对齐 / Burned in bottom-center with outline.
            </p>
          )}
        </div>

        {/* 背景音乐（可选，仅支持本人上传） */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-white/40">背景音乐 / Background music</p>
            <span className="text-[9px] text-white/30 shrink-0">mp3 / m4a / wav · ≤20MB</span>
          </div>
          <div className="flex items-center gap-2">
            <label
              className={`${optionClass(Boolean(bgm))} cursor-pointer shrink-0 ${
                bgmUploading ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              {bgmUploading ? '上传中… / Uploading' : bgm ? '更换 / Replace' : '选择音乐 / Choose'}
              <input
                type="file"
                accept=".mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/wav"
                className="hidden"
                onChange={(event) => { void handlePickBgm(event); }}
              />
            </label>
            {bgm ? (
              <>
                <span className="text-[10px] text-white/60 truncate flex-1" title={bgm.name}>{bgm.name}</span>
                <button
                  type="button"
                  onClick={() => { setBgm(null); setBgmHint(null); }}
                  className="shrink-0 text-[10px] text-white/40 hover:text-white/70 px-1.5 py-0.5"
                >
                  移除 / Remove
                </button>
              </>
            ) : (
              <span className="text-[10px] text-white/30">不添加 / None</span>
            )}
          </div>
          {bgm && (
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-white/40 shrink-0">音量 / Volume</span>
              <input
                type="range"
                min={10}
                max={60}
                step={5}
                value={bgmVolume}
                onChange={(event) => setBgmVolume(Number(event.target.value))}
                className="flex-1 accent-blue-400"
              />
              <span className="text-[9px] text-white/50 w-8 text-right">{bgmVolume}%</span>
            </div>
          )}
          {bgmHint && <p className="text-[10px] text-amber-300/90 break-words">{bgmHint}</p>}
          {bgm && (
            <p className="text-[9px] leading-relaxed text-white/30">
              原声保留，结尾自动淡出；请确保拥有该音乐的使用权 / Original audio kept, fades out at the end.
            </p>
          )}
        </div>

        {/* 封面（可选，默认取成片首帧） */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-white/40">封面 / Cover</p>
            <span className="text-[9px] text-white/30 shrink-0">jpg / png / webp · ≤5MB</span>
          </div>
          <div className="flex items-center gap-2">
            <label
              className={`${optionClass(Boolean(cover))} cursor-pointer shrink-0 ${
                coverUploading ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              {coverUploading ? '上传中… / Uploading' : cover ? '更换 / Replace' : '选择图片 / Choose'}
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(event) => { void handlePickCover(event); }}
              />
            </label>
            {cover ? (
              <>
                <span className="text-[10px] text-white/60 truncate flex-1" title={cover.name}>{cover.name}</span>
                <button
                  type="button"
                  onClick={() => { setCover(null); setCoverHint(null); }}
                  className="shrink-0 text-[10px] text-white/40 hover:text-white/70 px-1.5 py-0.5"
                >
                  恢复默认 / Reset
                </button>
              </>
            ) : (
              <span className="text-[10px] text-white/30">自动首帧 / First frame</span>
            )}
          </div>
          {coverHint && <p className="text-[10px] text-amber-300/90 break-words">{coverHint}</p>}
          {cover && (
            <p className="text-[9px] leading-relaxed text-white/30">
              图片等比缩放至宽 1280 以内 / Image scales to max width 1280.
            </p>
          )}
        </div>

        {/* 片头片尾（可选，用户上传，自动统一规格后拼接） */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-white/40">片头片尾 / Intro &amp; Outro</p>
            <span className="text-[9px] text-white/30 shrink-0">mp4 · ≤30MB · ≤15s</span>
          </div>
          <div className="space-y-1.5">
            {([
              { kind: 'intro' as const, label: '片头 / Intro', value: intro },
              { kind: 'outro' as const, label: '片尾 / Outro', value: outro }
            ]).map(({ kind, label, value }) => (
              <div key={kind} className="flex items-center gap-2">
                <label
                  className={`${optionClass(Boolean(value))} cursor-pointer shrink-0 ${
                    edgeUploading === kind ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  {edgeUploading === kind
                    ? '上传中… / Uploading'
                    : value
                      ? (kind === 'intro' ? '更换片头 / Replace' : '更换片尾 / Replace')
                      : label}
                  <input
                    type="file"
                    accept=".mp4,.mov,.m4v,.webm,video/mp4,video/quicktime,video/webm"
                    className="hidden"
                    onChange={(event) => { void handlePickEdge(kind, event); }}
                  />
                </label>
                <span className="text-[10px] text-white/50 truncate flex-1" title={value?.name || ''}>
                  {value ? value.name : '不添加 / None'}
                </span>
                {value && (
                  <button
                    type="button"
                    onClick={() => {
                      if (kind === 'intro') setIntro(null);
                      else setOutro(null);
                      setEdgeHint(null);
                    }}
                    className="shrink-0 text-[10px] text-white/40 hover:text-white/70 px-1.5 py-0.5"
                  >
                    移除 / Remove
                  </button>
                )}
              </div>
            ))}
          </div>
          {edgeTemplateOpen ? (
            <EdgeTemplatePanel
              kind={edgeTemplateKind}
              onKindChange={setEdgeTemplateKind}
              onGenerated={(kind, edge) => {
                if (kind === 'intro') setIntro(edge);
                else setOutro(edge);
                setEdgeTemplateOpen(false);
                setEdgeHint(`已生成${kind === 'intro' ? '片头' : '片尾'}：${edge.name}`);
              }}
              onClose={() => setEdgeTemplateOpen(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEdgeTemplateOpen(true)}
              disabled={Boolean(edgeUploading)}
              className="w-full px-2 py-1.5 rounded-lg text-[10px] font-semibold text-white/50 bg-white/[0.03] border border-dashed border-white/10 hover:text-blue-300 hover:border-blue-400/30 transition-all disabled:opacity-40"
            >
              ✦ 用模板生成片头/片尾 / Use a template
            </button>
          )}
          {edgeHint && <p className="text-[10px] text-amber-300/90 break-words">{edgeHint}</p>}
        </div>

        <p className="text-[10px] leading-relaxed text-white/40">
          共 {clipCount} 段，帧率 30fps。{canNoWatermark ? '请选择本次导出版本。' : '当前账号导出将自动添加水印。'}
          <br />
          {clipCount} clips at 30fps. {canNoWatermark ? 'Choose the version to export.' : 'Watermark will be added automatically.'}
        </p>

        {/* 水印 / 开始导出 */}
        {canNoWatermark ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onConfirm({ watermark: true, spec, bgm: bgmPayload, subtitle: subtitlePayload, cover: coverPayload, intro: introPayload, outro: outroPayload })}
              disabled={uploading}
              className="px-3 py-2 rounded-xl text-[11px] font-semibold bg-white/[0.06] text-white/80 hover:bg-white/[0.1] border border-white/10 disabled:opacity-40"
            >
              带水印
              <br />
              <span className="text-[9px] font-normal text-white/40">With watermark</span>
            </button>
            <button
              type="button"
              onClick={() => onConfirm({ watermark: false, spec, bgm: bgmPayload, subtitle: subtitlePayload, cover: coverPayload, intro: introPayload, outro: outroPayload })}
              disabled={uploading}
              className="px-3 py-2 rounded-xl text-[11px] font-semibold bg-blue-500/20 text-blue-200 hover:bg-blue-500/30 border border-blue-400/30 disabled:opacity-40"
            >
              无水印
              <br />
              <span className="text-[9px] font-normal text-blue-200/60">No watermark</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onConfirm({ watermark: true, spec, bgm: bgmPayload, subtitle: subtitlePayload, cover: coverPayload, intro: introPayload, outro: outroPayload })}
            disabled={uploading}
            className="w-full px-3 py-2 rounded-xl text-[11px] font-semibold bg-blue-500/20 text-blue-200 hover:bg-blue-500/30 border border-blue-400/30 disabled:opacity-40"
          >
            开始导出（含水印）
            <br />
            <span className="text-[9px] font-normal text-blue-200/60">Start export (with watermark)</span>
          </button>
        )}

        </div>

        {/* 最近导出记录 */}
        <div className="space-y-1.5 pt-1 border-t border-white/10">
          <p className="text-[10px] text-white/40">最近导出 / Recent exports</p>
          {stats && (stats.successRateExcludingSource ?? stats.successRate) !== null && (
            <p className="text-[10px] text-emerald-300/70">
              近 {stats.windowDays} 天成功率 {stats.successRateExcludingSource ?? stats.successRate}% · 平均{' '}
              {Math.max(1, Math.round(stats.avgDurationMs / 1000))}s
              {stats.sourceFailed > 0 ? ` · 源文件失效 ${stats.sourceFailed} 次` : ''}
            </p>
          )}
          {loadingHistory ? (
            <p className="text-[10px] text-white/30">加载中… / Loading…</p>
          ) : history.length === 0 ? (
            <p className="text-[10px] text-white/30">暂无记录 / No records yet</p>
          ) : (
            <ul className="space-y-1">
              {history.map((item) => (
                <li key={item.jobId} className="flex items-center gap-2 text-[10px] text-white/60">
                  <span className="truncate flex-1">
                    {item.resolution || '720p'} · {item.aspect || '16:9'} · {(item.total || 0)} 段 ·{' '}
                    {STATUS_LABEL[item.status] || item.status}
                    {item.status === 'done' && item.fileSize
                      ? ` · ${(item.fileSize / 1024 / 1024).toFixed(1)}MB`
                      : ''}
                  </span>
                  {item.status === 'done' && item.coverUrl && (
                    <button
                      type="button"
                      disabled={coverBusyId === item.jobId}
                      onClick={() => { void handleDownloadCover(item.jobId); }}
                      className="shrink-0 px-2 py-0.5 rounded-md bg-white/10 text-white/70 hover:bg-white/20 disabled:opacity-40"
                    >
                      {coverBusyId === item.jobId ? '封面…' : '封面 / Cover'}
                    </button>
                  )}
                  {item.status === 'done' && (
                    <button
                      type="button"
                      disabled={busyId === item.jobId}
                      onClick={() => { void handleDownload(item.jobId); }}
                      className="shrink-0 px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 hover:bg-blue-500/30 disabled:opacity-40"
                    >
                      {busyId === item.jobId ? '下载中…' : '下载 / Save'}
                    </button>
                  )}
                  {(item.status === 'failed' || item.status === 'cancelled') && (
                    <button
                      type="button"
                      onClick={() => onRetry(item.jobId)}
                      className="shrink-0 px-2 py-0.5 rounded-md bg-white/10 text-white/70 hover:bg-white/20"
                    >
                      重试 / Retry
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {hint && <p className="text-[10px] text-amber-300/90 break-words">{hint}</p>}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="w-full px-3 py-1.5 rounded-lg text-[10px] text-white/40 hover:text-white/70 hover:bg-white/[0.06]"
        >
          取消 / Cancel
        </button>
      </div>
    </div>
  );
};

export default ExportOptionsModal;
