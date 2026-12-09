import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PanelLeft, PanelRight } from 'lucide-react';
import VideoGenerator from './VideoGenerator.tsx';
import type { VideoGeneratorProps } from './VideoGenerator.tsx';
import ProjectScenePanel from './ProjectScenePanel.tsx';
import type { SceneDraft } from './ProjectScenePanel.tsx';
import AssetPanel from './AssetPanel.tsx';
import SceneInspector from './video/SceneInspector.tsx';
import VideoTaskList from './VideoTaskList.tsx';
import FloatingPlayer from './video/FloatingPlayer.tsx';
import TaskDock from './video/TaskDock.tsx';
import StoryboardCanvas from './video/canvas/StoryboardCanvas.tsx';
import type { VideoScene } from '../services/videoWorkbenchApi.ts';
import { updateScene } from '../services/videoWorkbenchApi.ts';
import type { VideoTask } from '../services/videoTaskApi.ts';
import { getVideoTask, isSucceededStatus } from '../services/videoTaskApi.ts';
import { createMergeJob, getMergeJob, cancelMergeJob, retryMergeJob, downloadMergeJob, saveVideoBlob } from '../services/videoExportService.ts';
import type { ExportBgmRequest, ExportCoverRequest, ExportEdgeRequest, ExportSpec, ExportSubtitleRequest } from '../services/videoExportService.ts';
import { ExportOptionsModal } from './video/ExportOptionsModal.tsx';
import { BatchExportModal } from './video/BatchExportModal.tsx';
import '../src/styles/videoWorkbenchTokens.css';

/**
 * 视频工作台 P0 骨架：顶栏 + 主工作区 + 可折叠浮动面板。
 * 画布占满主区；左大纲、右资产以浮层呈现，不再挤占画布宽度。
 * 生成面板保持常驻挂载，切换视图不丢状态。
 */

interface VideoWorkbenchProps extends Omit<VideoGeneratorProps, 'appliedPrompt'> {
  /** 递增时重挂载生成面板（对应原 key={videoKey}） */
  resetKey?: number;
}

type CenterView = 'generate' | 'canvas';
type InspectorTab = 'props' | 'assets' | 'tasks';

const PANEL_PREF_KEY = 'video-ui-panels-v1';
/** 旧版单任务缓存：保留读写以兼容历史版本 */
const EXPORT_JOB_KEY = 'video-export-job-v1';
/** 多任务缓存：数组末位为主任务，其余任务后台并行轮询 */
const EXPORT_JOBS_KEY = 'video-export-jobs-v2';
const MAX_TRACKED_JOBS = 10;
/** 后台任务轮询间隔 */
const BACKGROUND_POLL_MS = 3500;

/** 读取待跟踪任务：优先多任务缓存，否则兼容旧版单任务 */
const readTrackedJobs = (): string[] => {
  try {
    const raw = localStorage.getItem(EXPORT_JOBS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
      }
    }
  } catch {
    /* ignore */
  }
  const legacy = localStorage.getItem(EXPORT_JOB_KEY);
  return legacy ? [legacy] : [];
};

/** 写入任务列表（去重、限长），并同步旧版单任务键 */
const writeTrackedJobs = (ids: string[]): string[] => {
  const unique = Array.from(new Set(ids.filter(Boolean))).slice(-MAX_TRACKED_JOBS);
  try {
    if (unique.length === 0) {
      localStorage.removeItem(EXPORT_JOBS_KEY);
      localStorage.removeItem(EXPORT_JOB_KEY);
    } else {
      localStorage.setItem(EXPORT_JOBS_KEY, JSON.stringify(unique));
      localStorage.setItem(EXPORT_JOB_KEY, unique[unique.length - 1]);
    }
  } catch {
    /* ignore */
  }
  return unique;
};

interface ExportJobState {
  jobId: string;
  progress: number;
  total: number;
  done: number;
  status: 'queued' | 'processing' | 'done' | 'failed' | 'cancelled';
  stage: string;
  error: string | null;
}

const STAGE_LABEL: Record<string, string> = {
  queued: '排队中 / Queued',
  downloading: '下载素材 / Downloading',
  transcoding: '转码中 / Transcoding',
  merging: '合并中 / Merging',
  watermarking: '添加水印 / Watermarking',
  subtitling: '烧录字幕 / Subtitles',
  mixing: '混音中 / Mixing audio',
  done: '已完成 / Done',
  failed: '失败 / Failed',
  cancelled: '已取消 / Cancelled'
};

interface PanelPrefs {
  left: boolean;
  right: boolean;
}

const readPanelPrefs = (): PanelPrefs => {
  try {
    const raw = localStorage.getItem(PANEL_PREF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PanelPrefs>;
      return { left: Boolean(parsed.left), right: Boolean(parsed.right) };
    }
  } catch {
    /* ignore */
  }
  return { left: window.innerWidth >= 1536, right: window.innerWidth >= 1280 };
};

/** 按画布顺序批量取成片，跳过未完成/失败/无地址的分镜 */
const resolvePlayableTasks = async (taskIds: string[]): Promise<VideoTask[]> => {
  const results = await Promise.all(taskIds.map((id) => getVideoTask(id).catch(() => null)));
  return results.filter((task): task is VideoTask => Boolean(task && isSucceededStatus(task.status) && task.resultUrl));
};

/** 拥有无水印导出权限的会员等级（与无水印下载权限一致） */
const NO_WATERMARK_TIERS = ['pro', 'plus', 'admin', 'dev'];

export const VideoWorkbench: React.FC<VideoWorkbenchProps> = ({ resetKey, ...generatorProps }) => {
  const [projectId, setProjectId] = useState<number | null>(null);
  const [selectedScene, setSelectedScene] = useState<VideoScene | null>(null);
  const [appliedPrompt, setAppliedPrompt] = useState<{ text: string; nonce: number } | null>(null);
  const [sceneRefreshKey, setSceneRefreshKey] = useState(0);
  const [centerView, setCenterView] = useState<CenterView>('generate');
  const [panels, setPanels] = useState<PanelPrefs>(readPanelPrefs);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('props');
  const [restoreRequest, setRestoreRequest] = useState<{ task: VideoTask; nonce: number } | null>(null);
  const [playerTask, setPlayerTask] = useState<VideoTask | null>(null);
  const [playlist, setPlaylist] = useState<VideoTask[]>([]);
  const [pendingExport, setPendingExport] = useState<VideoTask[] | null>(null);
  const [showBatchExport, setShowBatchExport] = useState(false);
  const [showExportHistory, setShowExportHistory] = useState(false);
  const [sequenceBusy, setSequenceBusy] = useState<'play' | 'export' | null>(null);
  const [exportJob, setExportJob] = useState<ExportJobState | null>(null);
  const [trackedJobs, setTrackedJobs] = useState<string[]>([]);
  const [viewHint, setViewHint] = useState<string | null>(null);
  const closedPlayerRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const pollFailuresRef = useRef(0);
  const activeJobRef = useRef<string | null>(null);
  const trackedJobsRef = useRef<string[]>([]);
  const downloadingRef = useRef<Set<string>>(new Set());
  const exportStartRef = useRef(0);
  const draftRef = useRef<SceneDraft | null>(null);
  const canExportNoWatermark = NO_WATERMARK_TIERS.includes(String(generatorProps.userTier || 'free').toLowerCase())
    || Boolean(generatorProps.isDeveloperMode);

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_PREF_KEY, JSON.stringify(panels));
    } catch {
      /* ignore */
    }
  }, [panels]);

  useEffect(() => {
    if (!viewHint) return;
    const timer = setTimeout(() => setViewHint(null), 3000);
    return () => clearTimeout(timer);
  }, [viewHint]);

  // 画布依赖项目数据：没有项目时打开左侧面板并提示，而不是让按钮看起来失灵
  const handleCanvasTab = useCallback(() => {
    if (!projectId) {
      setPanels((prev) => ({ ...prev, left: true }));
      setViewHint('请先在左侧选择或新建项目 / Select or create a project first');
      return;
    }
    setCenterView('canvas');
  }, [projectId]);

  // 窗口变窄时自动收起浮层，避免遮挡画布；变宽后不强行打开，尊重用户选择
  useEffect(() => {
    const handleResize = () => {
      const width = window.innerWidth;
      setPanels((prev) => {
        if (width < 1024) {
          return prev.left || prev.right ? { left: false, right: false } : prev;
        }
        if (width < 1280) {
          return prev.right ? { left: prev.left, right: false } : prev;
        }
        return prev;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleLeft = useCallback(() => setPanels((prev) => ({ ...prev, left: !prev.left })), []);
  const toggleRight = useCallback(() => setPanels((prev) => ({ ...prev, right: !prev.right })), []);

  // F 专注模式（收起两侧浮层）；Esc 关闭浮层
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
      }
      if (document.body.dataset.videoModal === '1') return;
      if (e.key === 'Escape') {
        setPanels((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      } else if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setPanels((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleDraftChange = useCallback((draft: SceneDraft) => {
    draftRef.current = draft;
  }, []);
  const getDraft = useCallback(() => draftRef.current, []);

  const handleUseScene = (scene: VideoScene) => {
    setSelectedScene(scene);
    setAppliedPrompt({ text: scene.prompt || '', nonce: Date.now() });
  };

  // 画布双击节点：载入生成面板并回到生成视图
  const handleCanvasOpen = (scene: VideoScene) => {
    handleUseScene(scene);
    setCenterView('generate');
  };

  const handleCanvasSelect = useCallback((scene: VideoScene | null) => {
    setSelectedScene(scene);
  }, []);

  // 把任务关联到当前选中分镜（用户点击任务行的「关联」按钮）
  const handleLinkTask = useCallback(async (task: VideoTask) => {
    if (!selectedScene || !projectId) return;
    try {
      const saved = await updateScene(projectId, selectedScene.sceneId, { taskId: task.taskId });
      setSelectedScene(saved);
      setSceneRefreshKey((key) => key + 1);
    } catch (error) {
      console.warn('[VideoWorkbench] 关联任务到分镜失败:', error);
    }
  }, [selectedScene, projectId]);

  // 任务坞「恢复」：请求生成面板把任务视频放回播放器
  const handleRestoreFromDock = useCallback((task: VideoTask) => {
    setRestoreRequest({ task, nonce: Date.now() });
    setCenterView('generate');
  }, []);

  // 画布视图：选中已关联且生成成功的分镜时，自动弹出浮动播放器
  useEffect(() => {
    if (centerView !== 'canvas') return;
    const taskId = selectedScene?.taskId;
    if (!taskId || taskId === closedPlayerRef.current) {
      setPlayerTask(null);
      return;
    }
    const controller = new AbortController();
    getVideoTask(taskId, controller.signal)
      .then((task) => {
        if (controller.signal.aborted || !task) return;
        if (!isSucceededStatus(task.status) || !task.resultUrl) return;
        setPlaylist([]);
        setPlayerTask(task);
      })
      .catch(() => {
        /* 静默失败，不打扰画布操作 */
      });
    return () => controller.abort();
  }, [centerView, selectedScene?.taskId]);

  const handleClosePlayer = useCallback(() => {
    closedPlayerRef.current = playerTask?.taskId || null;
    setPlaylist([]);
    setPlayerTask(null);
  }, [playerTask]);

  // 任务坞播放：列表已带地址直接用，否则拉详情
  const handlePlayTask = useCallback(async (task: VideoTask) => {
    closedPlayerRef.current = null;
    setPlaylist([]);
    if (task.resultUrl) {
      setPlayerTask(task);
      return;
    }
    try {
      const detail = await getVideoTask(task.taskId);
      if (detail?.resultUrl) setPlayerTask(detail);
    } catch {
      /* 静默失败 */
    }
  }, []);

  // 画布连播：按顺序拉取成片，交给浮动播放器自动接播
  const handlePlaySequence = useCallback(async (taskIds: string[]) => {
    if (taskIds.length === 0 || sequenceBusy) return;
    setSequenceBusy('play');
    try {
      const tasks = await resolvePlayableTasks(taskIds);
      if (tasks.length === 0) {
        setViewHint('这些分镜还没有可播放的成片 / No playable clips yet');
        return;
      }
      closedPlayerRef.current = null;
      setPlaylist(tasks);
      setPlayerTask(tasks[0]);
      if (tasks.length < taskIds.length) {
        setViewHint(`已跳过 ${taskIds.length - tasks.length} 个未完成的分镜 / Skipped unfinished scenes`);
      }
    } finally {
      setSequenceBusy(null);
    }
  }, [sequenceBusy]);

  // 导出任务列表：末位为主任务（进度卡/主轮询），其余任务后台并行轮询
  const syncTrackedJobs = useCallback((ids: string[]) => {
    trackedJobsRef.current = writeTrackedJobs(ids);
    setTrackedJobs(trackedJobsRef.current);
  }, []);

  const addTrackedJobs = useCallback((jobIds: string[]) => {
    const merged = [...trackedJobsRef.current];
    jobIds.filter(Boolean).forEach((id) => {
      if (!merged.includes(id)) merged.push(id);
    });
    syncTrackedJobs(merged);
  }, [syncTrackedJobs]);

  const removeTrackedJob = useCallback((jobId: string) => {
    syncTrackedJobs(trackedJobsRef.current.filter((id) => id !== jobId));
  }, [syncTrackedJobs]);

  // 轮询导出任务：完成后自动下载；网络抖动最多重试 5 次
  const pollExportJob = useCallback(async (jobId: string) => {
    if (activeJobRef.current !== jobId) return;
    try {
      const job = await getMergeJob(jobId);
      if (activeJobRef.current !== jobId) return;
      pollFailuresRef.current = 0;
      setExportJob({
        jobId,
        progress: job.progress,
        total: job.total,
        done: job.done,
        status: job.status,
        stage: job.stage || '',
        error: job.error || null
      });
      if (job.status === 'done') {
        const blob = await downloadMergeJob(jobId);
        saveVideoBlob(blob, `Architect_Sequence_${Date.now()}.mp4`);
        removeTrackedJob(jobId);
        setViewHint('导出完成，已开始下载 / Export finished');
        // 还有其它任务时自动接续为主任务，保持进度卡与下载不中断
        const next = trackedJobsRef.current[trackedJobsRef.current.length - 1];
        if (next) {
          pollFailuresRef.current = 0;
          exportStartRef.current = Date.now();
          activeJobRef.current = next;
          setExportJob({ jobId: next, progress: 0, total: 0, done: 0, status: 'queued', stage: 'queued', error: null });
          void pollExportJob(next);
        } else {
          activeJobRef.current = null;
          setExportJob(null);
          setSequenceBusy(null);
        }
        return;
      }
      if (job.status === 'failed' || job.status === 'cancelled') {
        removeTrackedJob(jobId);
        setSequenceBusy(null);
        setViewHint(job.status === 'failed'
          ? `导出失败 / Export failed: ${job.error || '未知错误 / Unknown error'}`
          : '导出已取消 / Export cancelled');
        return;
      }
      pollTimerRef.current = window.setTimeout(() => { void pollExportJob(jobId); }, 1500);
    } catch (error) {
      if (activeJobRef.current !== jobId) return;
      pollFailuresRef.current += 1;
      if (pollFailuresRef.current >= 5) {
        removeTrackedJob(jobId);
        activeJobRef.current = null;
        setExportJob(null);
        setSequenceBusy(null);
        const message = error instanceof Error ? error.message : String(error);
        setViewHint(`导出状态查询失败 / Poll failed: ${message}`);
        return;
      }
      pollTimerRef.current = window.setTimeout(() => { void pollExportJob(jobId); }, 3000);
    }
  }, [removeTrackedJob]);

  // 刷新页面后恢复所有未完成的导出任务（末位为主任务）
  useEffect(() => {
    const jobs = readTrackedJobs();
    trackedJobsRef.current = jobs;
    setTrackedJobs(jobs);
    const primary = jobs[jobs.length - 1];
    if (!primary) return undefined;
    pollFailuresRef.current = 0;
    activeJobRef.current = primary;
    exportStartRef.current = Date.now();
    setSequenceBusy('export');
    setExportJob({ jobId: primary, progress: 0, total: 0, done: 0, status: 'queued', stage: 'queued', error: null });
    void pollExportJob(primary);
    return () => {
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    };
  }, [pollExportJob]);

  // 后台任务并行轮询：完成后自动下载并移出列表，失败则提示并移出
  useEffect(() => {
    const timer = window.setInterval(() => {
      const active = activeJobRef.current;
      const pending = trackedJobsRef.current.filter((id) => id !== active && !downloadingRef.current.has(id));
      if (pending.length === 0) return;
      void (async () => {
        for (const jobId of pending) {
          try {
            const job = await getMergeJob(jobId);
            if (activeJobRef.current === jobId) continue;
            if (job.status === 'done') {
              downloadingRef.current.add(jobId);
              try {
                const blob = await downloadMergeJob(jobId);
                saveVideoBlob(blob, `Architect_Sequence_${Date.now()}.mp4`);
                setViewHint('后台导出完成，已开始下载 / Background export finished');
              } finally {
                downloadingRef.current.delete(jobId);
                if (activeJobRef.current !== jobId) removeTrackedJob(jobId);
              }
            } else if (job.status === 'failed' || job.status === 'cancelled') {
              removeTrackedJob(jobId);
              setViewHint(job.status === 'failed'
                ? `导出失败 / Export failed: ${job.error || '未知错误 / Unknown error'}`
                : '导出已取消 / Export cancelled');
            }
          } catch {
            /* 网络抖动：下一轮继续 */
          }
        }
      })();
    }, BACKGROUND_POLL_MS);
    return () => window.clearInterval(timer);
  }, [removeTrackedJob]);

  // 提交后台导出任务并轮询进度（后端会按会员等级再次校验规格与水印权限）
  const runExport = useCallback(async (
    tasks: VideoTask[],
    withWatermark: boolean,
    spec: ExportSpec,
    bgm: ExportBgmRequest | null,
    subtitle: ExportSubtitleRequest | null,
    cover: ExportCoverRequest | null,
    intro: ExportEdgeRequest | null,
    outro: ExportEdgeRequest | null
  ) => {
    setSequenceBusy('export');
    pollFailuresRef.current = 0;
    exportStartRef.current = Date.now();
    setExportJob({
      jobId: '',
      progress: 0,
      total: tasks.length,
      done: 0,
      status: 'queued',
      stage: 'queued',
      error: null
    });
    try {
      const job = await createMergeJob({
        urls: tasks.map((task) => task.resultUrl as string),
        watermark: withWatermark,
        spec,
        bgm,
        subtitle,
        cover,
        intro,
        outro
      });
      addTrackedJobs([job.jobId]);
      activeJobRef.current = job.jobId;
      setExportJob({
        jobId: job.jobId,
        progress: job.progress,
        total: tasks.length,
        done: 0,
        status: 'queued',
        stage: job.stage || 'queued',
        error: null
      });
      setViewHint('已提交导出任务，后台处理中 / Export queued');
      void pollExportJob(job.jobId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setExportJob(null);
      setSequenceBusy(null);
      setViewHint(`提交导出失败 / Failed to start export: ${message}`);
    }
  }, [pollExportJob, addTrackedJobs]);

  // 取消导出：终止后端任务并清理本地轮询
  const handleCancelExport = useCallback(async () => {
    const jobId = exportJob?.jobId;
    if (!jobId) return;
    activeJobRef.current = null;
    if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    try {
      await cancelMergeJob(jobId);
    } catch {
      /* 网络异常时仍在本地清理，后端会在重启/清理时回收 */
    }
    removeTrackedJob(jobId);
    setExportJob(null);
    setSequenceBusy(null);
    setViewHint('已取消导出 / Export cancelled');
  }, [exportJob, removeTrackedJob]);

  // 重试失败的导出任务（复用原任务与源地址）
  const handleRetryExport = useCallback(async () => {
    const jobId = exportJob?.jobId;
    if (!jobId) return;
    setSequenceBusy('export');
    pollFailuresRef.current = 0;
    exportStartRef.current = Date.now();
    setExportJob({
      jobId,
      progress: 0,
      total: exportJob.total,
      done: 0,
      status: 'queued',
      stage: 'queued',
      error: null
    });
    try {
      await retryMergeJob(jobId);
      activeJobRef.current = jobId;
      addTrackedJobs([jobId]);
      void pollExportJob(jobId);
    } catch (error) {
      setSequenceBusy(null);
      const message = error instanceof Error ? error.message : String(error);
      setViewHint(`重试失败 / Retry failed: ${message}`);
    }
  }, [exportJob, pollExportJob, addTrackedJobs]);

  // 关闭失败提示
  const handleDismissExport = useCallback(() => {
    if (exportJob?.jobId) removeTrackedJob(exportJob.jobId);
    activeJobRef.current = null;
    if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    setExportJob(null);
    setSequenceBusy(null);
  }, [exportJob, removeTrackedJob]);

  // 预计剩余时间（按已完成比例估算，仅作参考）
  const exportEta = (() => {
    if (!exportJob || exportJob.status !== 'processing' || exportJob.progress < 5 || !exportStartRef.current) return '';
    const elapsed = (Date.now() - exportStartRef.current) / 1000;
    const remaining = Math.round((elapsed * (100 - exportJob.progress)) / exportJob.progress);
    return remaining >= 3 ? `约 ${remaining}s` : '';
  })();
  const exportFinished = exportJob?.status === 'failed' || exportJob?.status === 'cancelled';
  /** 除当前主任务外仍在进行的导出任务数 */
  const extraJobCount = exportJob ? trackedJobs.filter((id) => id !== exportJob.jobId).length : 0;

  // 画布拼接导出：统一进入导出设置（规格/配额/历史），无权限时由后端强制水印
  const handleExportSequence = useCallback(async (taskIds: string[]) => {
    if (taskIds.length < 2 || sequenceBusy) return;
    setSequenceBusy('export');
    try {
      const tasks = await resolvePlayableTasks(taskIds);
      if (tasks.length < 2) {
        setViewHint('至少需要 2 段成片才能拼接 / Need at least 2 finished clips');
        return;
      }
      setPendingExport(tasks);
    } finally {
      setSequenceBusy(null);
    }
  }, [sequenceBusy]);

  const confirmExport = useCallback((options: {
    watermark: boolean;
    spec: ExportSpec;
    bgm: ExportBgmRequest | null;
    subtitle: ExportSubtitleRequest | null;
    cover: ExportCoverRequest | null;
    intro: ExportEdgeRequest | null;
    outro: ExportEdgeRequest | null;
  }) => {
    const tasks = pendingExport;
    setPendingExport(null);
    if (tasks) void runExport(tasks, options.watermark, options.spec, options.bgm, options.subtitle, options.cover, options.intro, options.outro);
  }, [pendingExport, runExport]);

  // 历史任务重试：关闭弹窗并接管轮询，后端复用原任务与源地址
  const handleHistoryRetry = useCallback((jobId: string) => {
    setPendingExport(null);
    setSequenceBusy('export');
    pollFailuresRef.current = 0;
    exportStartRef.current = Date.now();
    setExportJob({ jobId, progress: 0, total: 0, done: 0, status: 'queued', stage: 'queued', error: null });
    void retryMergeJob(jobId)
      .then(() => {
        activeJobRef.current = jobId;
        addTrackedJobs([jobId]);
        void pollExportJob(jobId);
      })
      .catch((error) => {
        setSequenceBusy(null);
        setExportJob(null);
        const message = error instanceof Error ? error.message : String(error);
        setViewHint(`重试失败 / Retry failed: ${message}`);
      });
  }, [pollExportJob, addTrackedJobs]);

  const tabClass = (active: boolean) =>
    `px-3 h-7 rounded-full text-[11px] font-medium transition-colors ${
      active
        ? 'bg-[var(--kb-surface)] text-[var(--kb-text)] shadow-[var(--kb-e1)]'
        : 'text-[var(--kb-text-3)] hover:text-[var(--kb-text)]'
    }`;

  // 生成视图在桌面端为大纲/资产留出空间，避免被浮动面板遮挡
  const generatePadding = [
    'px-4 py-4 sm:px-6',
    panels.left ? 'lg:pl-[276px]' : 'lg:pl-6',
    panels.right ? 'lg:pr-[316px]' : 'lg:pr-6'
  ].join(' ');

  const leftPanel = (
    <ProjectScenePanel
      onUseScene={handleUseScene}
      onProjectChange={setProjectId}
      onSceneChange={setSelectedScene}
      getDraft={getDraft}
      refreshKey={sceneRefreshKey}
      externalSelectedSceneId={selectedScene?.sceneId ?? null}
      onBatchExport={() => setShowBatchExport(true)}
    />
  );

  const inspectorTabClass = (active: boolean) =>
    `flex-1 px-1 py-1.5 rounded-lg text-[10px] font-semibold transition-colors ${
      active ? 'bg-white/[0.08] text-white/85' : 'text-white/35 hover:text-white/65'
    }`;

  const rightPanel = (
    <div className="space-y-3">
      <div
        className="flex items-center gap-0.5 p-0.5 rounded-xl bg-white/[0.04] border border-[var(--vw-border)] sticky top-0 z-10"
        role="tablist"
        aria-label="检查器页签 / Inspector tabs"
      >
        <button type="button" role="tab" aria-selected={inspectorTab === 'props'} onClick={() => setInspectorTab('props')} className={inspectorTabClass(inspectorTab === 'props')}>
          属性
        </button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'assets'} onClick={() => setInspectorTab('assets')} className={inspectorTabClass(inspectorTab === 'assets')}>
          资产
        </button>
        <button type="button" role="tab" aria-selected={inspectorTab === 'tasks'} onClick={() => setInspectorTab('tasks')} className={inspectorTabClass(inspectorTab === 'tasks')}>
          任务
        </button>
      </div>

      <div role="tabpanel" aria-label="检查器内容 / Inspector content">

      {inspectorTab === 'props' && (
        <SceneInspector
          projectId={projectId}
          scene={selectedScene}
          onLoadToGenerator={(scene) => {
            handleUseScene(scene);
            setCenterView('generate');
          }}
          onSaved={(saved) => {
            setSelectedScene(saved);
            setSceneRefreshKey((key) => key + 1);
          }}
        />
      )}

      {inspectorTab === 'assets' && <AssetPanel projectId={projectId} sceneId={selectedScene?.sceneId ?? null} />}

      {inspectorTab === 'tasks' && (
        centerView === 'canvas' ? (
          <VideoTaskList
            onRestore={handleRestoreFromDock}
            activeTaskId={selectedScene?.taskId ?? null}
            onLinkToScene={selectedScene ? handleLinkTask : undefined}
          />
        ) : (
          <div className="px-1 py-8 text-center space-y-1">
            <p className="text-[11px] text-white/35">生成视图底部已内置任务列表</p>
            <p className="text-[10px] text-white/20">切到画布后，任务坞可恢复视频到播放器</p>
          </div>
        )
      )}
      </div>
    </div>
  );

  return (
    <div className="video-workbench relative flex flex-col w-full h-full overflow-hidden bg-[var(--vw-bg-canvas)] text-[var(--vw-text)]">
      {/* 顶栏 */}
      <header
        className="vw-topbar relative z-40 h-11 shrink-0 flex items-center gap-2 px-3"
        style={{ background: 'var(--kb-surface)', borderBottom: '1px solid var(--kb-line)' }}
      >
        <button
          type="button"
          onClick={toggleLeft}
          className="vw-icon-btn"
          data-active={panels.left}
          title="项目与分镜 / Project & Scenes"
          aria-label="切换项目与分镜面板"
        >
          <PanelLeft size={15} />
        </button>

        <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[var(--kb-surface-2)] border border-[var(--kb-line)]">
          <button type="button" onClick={() => setCenterView('generate')} className={tabClass(centerView === 'generate')} aria-pressed={centerView === 'generate'}>
            <span className="sm:hidden">生成</span>
            <span className="hidden sm:inline">生成 / Generate</span>
          </button>
          <button
            type="button"
            onClick={handleCanvasTab}
            className={`${tabClass(centerView === 'canvas')} ${projectId ? '' : 'opacity-60'}`}
            aria-pressed={centerView === 'canvas'}
            title="分镜画布 / Storyboard canvas"
          >
            <span className="sm:hidden">画布</span>
            <span className="hidden sm:inline">画布 / Canvas</span>
          </button>
        </div>

        <div className="ml-auto flex items-center gap-2 min-w-0">
          {viewHint ? (
            <span className="text-[10px] text-amber-300/90 hidden sm:inline truncate">{viewHint}</span>
          ) : centerView === 'canvas' ? (
            <span className="text-[10px] text-[var(--vw-text-3)] hidden sm:inline truncate">
              拖动节点排布，双击载入生成面板
            </span>
          ) : null}
          <button
            type="button"
            onClick={toggleRight}
            className="vw-icon-btn"
            data-active={panels.right}
            title="资产面板 / Assets"
            aria-label="切换资产面板"
          >
            <PanelRight size={15} />
          </button>
        </div>
      </header>

      {/* 主工作区 */}
      <div className="relative flex-1 min-h-0">
        {/* 生成视图（保持挂载，切换不丢状态） */}
        <div className={`absolute inset-0 overflow-y-auto custom-scrollbar ${centerView === 'generate' ? '' : 'hidden'}`}>
          <div className={generatePadding}>
            <VideoGenerator
              key={resetKey}
              {...generatorProps}
              appliedPrompt={appliedPrompt}
              onDraftChange={handleDraftChange}
              activeTaskId={selectedScene?.taskId ?? null}
              onLinkTask={selectedScene ? handleLinkTask : undefined}
              restoreRequest={restoreRequest}
            />
          </div>
        </div>

        {/* 画布满高视图 */}
        {centerView === 'canvas' && (
          <>
            <div className="absolute inset-0">
              <StoryboardCanvas
                projectId={projectId}
                selectedSceneId={selectedScene?.sceneId ?? null}
                refreshKey={sceneRefreshKey}
                onSelectScene={handleCanvasSelect}
                onUseScene={handleCanvasOpen}
                onPlaySequence={handlePlaySequence}
                onExportSequence={handleExportSequence}
                sequenceBusy={sequenceBusy}
                fill
              />
            </div>
            {/* 底部任务坞：常驻状态条，展开可播放/关联 */}
            <TaskDock
              activeTaskId={selectedScene?.taskId ?? null}
              hasSelectedScene={Boolean(selectedScene)}
              onPlay={handlePlayTask}
              onLinkToScene={(task) => { void handleLinkTask(task); }}
              className={`bottom-3 ${panels.left ? 'left-3 lg:left-[276px]' : 'left-3'}`}
            />

            {playerTask && (
              <FloatingPlayer
                task={playerTask}
                playlist={playlist}
                onClose={handleClosePlayer}
                className={`bottom-3 ${panels.right ? 'right-3 lg:right-[316px]' : 'right-3'}`}
              />
            )}

            {/* 导出设置：规格 / 配额 / 历史 + 会员水印选择 */}
            {pendingExport && (
              <ExportOptionsModal
                clipCount={pendingExport.length}
                canNoWatermark={canExportNoWatermark}
                onConfirm={confirmExport}
                onCancel={() => setPendingExport(null)}
                onRetry={handleHistoryRetry}
              />
            )}
          </>
        )}

        {/* 左浮动面板 */}
        {panels.left && (
          <>
            <div
              className="absolute inset-0 z-30 bg-black/50 lg:hidden"
              onClick={toggleLeft}
              aria-hidden="true"
            />
            <aside className="vw-panel absolute z-30 left-0 top-0 bottom-0 w-[min(86vw,300px)] lg:left-3 lg:top-3 lg:bottom-3 lg:w-[260px] lg:rounded-[var(--vw-radius-panel)] overflow-y-auto custom-scrollbar p-3">
              {leftPanel}
            </aside>
          </>
        )}

        {/* 右浮动面板 */}
        {panels.right && (
          <>
            <div
              className="absolute inset-0 z-30 bg-black/50 lg:hidden"
              onClick={toggleRight}
              aria-hidden="true"
            />
            <aside className="vw-panel absolute z-30 right-0 top-0 bottom-0 w-[min(86vw,320px)] lg:right-3 lg:top-3 lg:bottom-3 lg:w-[300px] lg:rounded-[var(--vw-radius-panel)] overflow-y-auto custom-scrollbar p-3">
              {rightPanel}
            </aside>
          </>
        )}
      </div>

      {/* 导出进度条：后台任务进行时浮在底部，不阻塞画布操作 */}
      {exportJob && (
        <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[120] vw-panel rounded-xl px-4 py-2.5 w-[min(92vw,380px)] space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-white/80">
            <span>
              {exportJob.status === 'failed'
                ? '导出失败 / Export failed'
                : exportJob.status === 'cancelled'
                  ? '已取消 / Cancelled'
                  : '正在导出 / Exporting'}
            </span>
            <span>{exportJob.progress}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${exportFinished ? 'bg-red-400/70' : 'bg-blue-400'}`}
              style={{ width: `${exportJob.progress}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-white/40 truncate">
              {exportFinished
                ? (exportJob.error || (exportJob.status === 'cancelled' ? '任务已取消 / Cancelled' : '未知错误 / Unknown error'))
                : `${STAGE_LABEL[exportJob.stage] || '处理中 / Working'} · ${exportJob.done}/${exportJob.total} 段${exportEta ? ` · ${exportEta}` : ''}`}
            </p>
            <div className="flex items-center gap-1 shrink-0">
              {exportFinished ? (
                <>
                  <button
                    type="button"
                    onClick={handleRetryExport}
                    className="px-2 py-0.5 rounded-md text-[10px] bg-blue-500/20 text-blue-300 hover:bg-blue-500/30"
                  >
                    重试 / Retry
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissExport}
                    className="px-2 py-0.5 rounded-md text-[10px] bg-white/10 text-white/60 hover:bg-white/20"
                  >
                    关闭 / Close
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="px-2 py-0.5 rounded-md text-[10px] bg-white/10 text-white/60 hover:bg-white/20"
                >
                  取消 / Cancel
                </button>
              )}
            </div>
          </div>
          {extraJobCount > 0 && (
            <div className="flex items-center justify-between text-[10px] text-white/35">
              <span>另有 {extraJobCount} 个任务进行中 / {extraJobCount} more running</span>
              <button
                type="button"
                onClick={() => setShowExportHistory(true)}
                className="px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-white/55"
              >
                查看记录 / View
              </button>
            </div>
          )}
        </div>
      )}

      {/* 批量导出：多个项目各生成一条成片，提交后打开导出记录查看进度 */}
      {showBatchExport && (
        <BatchExportModal
          canNoWatermark={canExportNoWatermark}
          onClose={() => setShowBatchExport(false)}
          onSubmitted={(ok, failed, jobIds) => {
            setShowBatchExport(false);
            addTrackedJobs(jobIds);
            const primary = jobIds[jobIds.length - 1];
            if (primary) {
              pollFailuresRef.current = 0;
              exportStartRef.current = Date.now();
              activeJobRef.current = primary;
              setSequenceBusy('export');
              setExportJob({ jobId: primary, progress: 0, total: 0, done: 0, status: 'queued', stage: 'queued', error: null });
              void pollExportJob(primary);
            }
            setShowExportHistory(true);
            setViewHint(failed > 0
              ? `已提交 ${ok} 个导出任务，${failed} 个未能提交 / ${ok} queued, ${failed} failed`
              : `已提交 ${ok} 个导出任务 / ${ok} export jobs queued`);
          }}
        />
      )}

      {showExportHistory && (
        <ExportOptionsModal
          historyOnly
          clipCount={0}
          canNoWatermark={canExportNoWatermark}
          onConfirm={() => {}}
          onCancel={() => setShowExportHistory(false)}
          onRetry={(jobId) => {
            setShowExportHistory(false);
            handleHistoryRetry(jobId);
          }}
        />
      )}
    </div>
  );
};

export default VideoWorkbench;
