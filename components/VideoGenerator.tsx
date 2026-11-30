
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { GeminiService, DEFAULT_SYSTEM_PRESETS } from '../services/geminiService.ts';
import { Ph8UsageService } from '../services/ph8UsageService.ts';
import { videoBlobService } from '../services/videoBlobService.ts';
import { downloadProVideo, downloadStandardVideo } from '../services/videoDownloadManager.ts';
import { fetchRestoredVideoUrl } from '../services/videoRestoreService.ts';
import { STORAGE_KEY, loadWorkbenchState, clearPendingReloadRef, saveWorkbenchStateSoon } from '../services/videoWorkbenchStorage.ts';
import { parseSupportedDurations, calculateAutoDuration } from '../services/videoDurationUtils.ts';
import { scheduleWatermarkPreload } from '../services/videoPreloadService.ts';
import { useVideoGenerationTask } from '../hooks/useVideoGenerationTask.ts';
import VideoTaskList from './VideoTaskList.tsx';
import type { VideoTask } from '../services/videoTaskApi.ts';
import { UserTier, Language } from '../types.ts';
import { getTranslation } from '../i18n/locales.ts';

export interface VideoGeneratorProps {
  instructions: typeof DEFAULT_SYSTEM_PRESETS;
  onReset: () => void;
  onBack?: () => void;
  onVideoGenerated?: (result: { url: string; prompt: string; videoRef?: string }) => void;
  fontSize?: number;
  userTier?: UserTier;
  points: { daily: number; purchased: number; bonus?: number };
  onConsumePoints: (opts: { amount: number; feature?: string; modelId?: string }) => Promise<boolean>;
  useThirdPartyGateway?: boolean;
  isDeveloperMode?: boolean;
  language?: Language;
  onBusyStateChange?: (busy: boolean) => void;
  /** P1-B：从左侧分镜“应用”提示词；nonce 变化时覆盖当前提示词 */
  appliedPrompt?: { text: string; nonce: number } | null;
  /** P1-B：把当前生成参数同步给外层，供“保存到分镜”使用 */
  onDraftChange?: (draft: { prompt: string; model: string; params: Record<string, unknown> }) => void;
  /** P1-B：当前选中分镜已绑定的任务 ID，用于任务列表高亮 */
  activeTaskId?: string | null;
  /** P1-B：把任务关联到当前选中分镜；未选中分镜时由外层不传 */
  onLinkTask?: (task: VideoTask) => void | Promise<void>;
}

const VideoGenerator: React.FC<VideoGeneratorProps> = ({ instructions, onReset, onBack, onVideoGenerated, fontSize = 18, userTier = 'free', points, onConsumePoints, useThirdPartyGateway = false, isDeveloperMode = false, language = 'zh-CN', onBusyStateChange, appliedPrompt, onDraftChange, activeTaskId, onLinkTask }) => {
  const t = getTranslation(language);
  const isDeveloper = userTier === 'pro' || userTier === 'plus' || isDeveloperMode;
  const [prompt, setPrompt] = useState('');
  const [assets, setAssets] = useState<string[]>([]);
  const [originalAssets, setOriginalAssets] = useState<string[]>([]); // 裁剪前原始底图
  const [lockedAssets, setLockedAssets] = useState<boolean[]>([]); // 每张底图独立锁定状态
  const [aspectRatio, setAspectRatio] = useState<string>('16:9');
  const [selectedEngine, setSelectedEngine] = useState<string>('SeeDance-1.0PF');

  // 视频生成参数（API 可控）
  const [videoResolution, setVideoResolution] = useState<'720p' | '1080p'>('720p');
  const [videoDuration, setVideoDuration] = useState<number>(-1);
  const [cameraFixed, setCameraFixed] = useState<boolean>(false);
  const [videoSeed, setVideoSeed] = useState<number | null>(null);

  const engineToModelId: Record<string, string> = {
    'SeeDance-1.0PF': 'doubao-seedance-1-0-pro-fast-251015',
    'SeeDance-1.5': 'doubao-seedance-1-5-pro-251215',
    'SeeDance-2.0F': 'doubao-seedance-2-0-fast',
    'SeeDance-2.0': 'doubao-seedance-2-0',
  };
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [previousVideoUrl, setPreviousVideoUrl] = useState<string | null>(null);
  const [watermarkedVideoUrl, setWatermarkedVideoUrl] = useState<string | null>(null);
  const [isWatermarkProcessing, setIsWatermarkProcessing] = useState(false);
  const [showEngineDropdown, setShowEngineDropdown] = useState(false); // [Bug修复] 补充缺失的状态声明
  const [lastVideoRef, setLastVideoRef] = useState<any>(null);
  const [referenceVideos, setReferenceVideos] = useState<string[]>([]);

  // 根据用户等级决定预览视频源
  // free 用户：预览已烧录水印的视频，右键保存也是带水印的
  // pro/plus/dev：预览原始高清，CSS 叠加层仅作品牌展示
  const previewVideoSrc = (isDeveloper ? videoUrl : (watermarkedVideoUrl || videoUrl)) || '';
  const shouldShowWatermarkOverlay = isDeveloper; // 仅付费用户显示叠加层作为视觉提示
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const blobUrlRef = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // 组件卸载时释放 Blob URL（仅释放非持久的临时 URL）
  useEffect(() => {
    return () => {
      if (blobUrlRef.current?.startsWith('blob:')) {
        // 如果该 URL 已被标记为持久化（用于聊天气泡等跨组件共享），则不释放
        if (!videoBlobService.isPersistent(blobUrlRef.current)) {
          URL.revokeObjectURL(blobUrlRef.current);
        } else {
          console.log('[VideoGenerator] 保留持久化 Blob URL，跳过释放:', blobUrlRef.current.substring(0, 40));
        }
      }
    };
  }, []);

  // 更新导航栏模型状态
  useEffect(() => {
    onBusyStateChange?.(isGenerating);
  }, [isGenerating, onBusyStateChange]);

  // [Bug修复] 依赖 referenceVideos，确保 cleanup 捕获最新值释放 Blob URL，防止内存泄漏
  useEffect(() => {
    const currentUrls = [...referenceVideos];
    return () => { currentUrls.forEach(url => URL.revokeObjectURL(url)); };
  }, [referenceVideos]);

  // 预加载 FFmpeg 和 Logo 以加快水印处理速度（动态导入，避免WASM加载失败导致组件崩溃）
  useEffect(() => scheduleWatermarkPreload(2000), []);

  const capabilities = useMemo(() => GeminiService.getVideoModelCapabilities(assets.length, useThirdPartyGateway), [assets.length, useThirdPartyGateway]);

  // 获取当前选定引擎的详细信息
  const currentEngineDetails = useMemo(() => {
    return capabilities.engineDetails?.[selectedEngine] || {
      supportedRatios: ['16:9'],
      duration: '5-15s'
    };
  }, [capabilities, selectedEngine]);

  const supportedDurations = useMemo(() => parseSupportedDurations(currentEngineDetails.duration), [currentEngineDetails]);

  const autoCalculatedDuration = useMemo(() => calculateAutoDuration(supportedDurations, prompt.length, assets.length), [supportedDurations, prompt.length, assets.length]);

  const displayDuration = videoDuration === -1 ? autoCalculatedDuration : videoDuration;

  useEffect(() => {
    const { snapshot, pendingReloadRef } = loadWorkbenchState();
    if (snapshot) {
      setPrompt(snapshot.prompt);
      setAssets(snapshot.assets);
      setOriginalAssets(snapshot.originalAssets);
      setLockedAssets(snapshot.lockedAssets);
      setAspectRatio(snapshot.aspectRatio);
      if (snapshot.selectedEngine) setSelectedEngine(snapshot.selectedEngine);
      if (snapshot.videoResolution) setVideoResolution(snapshot.videoResolution);
      if (typeof snapshot.videoDuration === 'number') setVideoDuration(snapshot.videoDuration);
      if (typeof snapshot.cameraFixed === 'boolean') setCameraFixed(snapshot.cameraFixed);
      if (snapshot.videoSeed !== undefined) setVideoSeed(snapshot.videoSeed);
      if (snapshot.videoUrl) setVideoUrl(snapshot.videoUrl);
      if (snapshot.watermarkedVideoUrl) setWatermarkedVideoUrl(snapshot.watermarkedVideoUrl);
      if (snapshot.lastVideoRef) setLastVideoRef(snapshot.lastVideoRef);
    }

    // 检查是否需要重新加载视频（blob URL 失效后）
    if (pendingReloadRef) {
      setIsGenerating(true);
      setProgress(90);
      setStatusText('正在恢复视频...');
      restoreVideoFromRef(pendingReloadRef);
    }
  }, []);

  // P1-B：左侧分镜点击“应用”时，覆盖当前提示词
  useEffect(() => {
    if (appliedPrompt && appliedPrompt.nonce) {
      setPrompt(appliedPrompt.text || '');
    }
  }, [appliedPrompt?.nonce]);

  // P1-B：把当前生成参数同步给外层（ref 持有回调，避免身份变化触发死循环）
  const draftChangeRef = useRef(onDraftChange);
  useEffect(() => { draftChangeRef.current = onDraftChange; });
  useEffect(() => {
    draftChangeRef.current?.({
      prompt,
      model: engineToModelId[selectedEngine] || selectedEngine,
      params: {
        aspectRatio,
        resolution: videoResolution,
        duration: videoDuration,
        camerafixed: cameraFixed,
        seed: videoSeed
      }
    });
  }, [prompt, selectedEngine, aspectRatio, videoResolution, videoDuration, cameraFixed, videoSeed]);

  // 从 videoRef 重新获取视频
  const restoreVideoFromRef = async (videoRef: string) => {
    try {
      const restoredUrl = await fetchRestoredVideoUrl(videoRef);
      setVideoUrl(restoredUrl);
      clearPendingReloadRef();
    } catch (error) {
      console.error('[VideoGenerator] 重新获取视频失败:', error);
      clearPendingReloadRef();
    } finally {
      setIsGenerating(false);
      setProgress(0);
      setStatusText('就绪');
    }
  };

  useEffect(() => {
    if (!currentEngineDetails.supportedRatios.includes(aspectRatio)) {
      setAspectRatio(currentEngineDetails.supportedRatios[0]);
    }
    // 确保当前选中的引擎在可用列表中，如果不在则重置为第一个可用引擎
    if (!capabilities.engines.find(e => e.id === selectedEngine)) {
      setSelectedEngine(capabilities.engines[0].id);
    }
  }, [capabilities, aspectRatio, selectedEngine, currentEngineDetails]);

  // 当视频比例改变时，自动将所有已上传底图重新裁剪到新比例
  useEffect(() => {
    if (originalAssets.length === 0) return;
    let cancelled = false;
    const recrop = async () => {
      const cropped = await Promise.all(
        originalAssets.map(orig => GeminiService.cropImageToRatio(orig, aspectRatio))
      );
      if (!cancelled) setAssets(cropped);
    };
    recrop();
    return () => { cancelled = true; };
  }, [aspectRatio]); // eslint-disable-line react-hooks/exhaustive-deps

  // localStorage 防抖写入
  useEffect(() => saveWorkbenchStateSoon(() => ({
    prompt, assets, originalAssets, lockedAssets, aspectRatio, selectedEngine, videoUrl, watermarkedVideoUrl, lastVideoRef, videoResolution, videoDuration, cameraFixed, videoSeed
  })), [prompt, assets, aspectRatio, selectedEngine, videoUrl, watermarkedVideoUrl, lastVideoRef, videoResolution, videoDuration, cameraFixed, videoSeed]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    if (files.length > 0) {
      const newOriginalAssets = [...originalAssets];
      const newAssets = [...assets];
      for (const file of files) {
        if (newOriginalAssets.length >= 9) break;
        const dataUrl = await new Promise<string>((res) => {
          const r = new FileReader();
          r.onload = () => res(r.result as string);
          r.readAsDataURL(file);
        });
        // 先压缩到 1024（保留原始比例，存入 originalAssets）
        const compressed = await GeminiService.compressImage(dataUrl);
        newOriginalAssets.push(compressed);
        // 再按当前视频比例裁剪（存入 assets，用于发送 API）
        const cropped = await GeminiService.cropImageToRatio(compressed, aspectRatio);
        newAssets.push(cropped);
      }
      setOriginalAssets(newOriginalAssets);
      setAssets(newAssets);
      setLockedAssets(prev => [...prev, ...newOriginalAssets.map(() => true)]); // 新上传默认锁定
      setLastVideoRef(null);
    }
    e.target.value = '';
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    if (files.length > 0) {
      setReferenceVideos(prev => {
        const urls = [...prev];
        for (const file of files) {
          if (urls.length >= 3) break;
          urls.push(URL.createObjectURL(file));
        }
        return urls;
      });
    }
    e.target.value = '';
  };

  const removeVideo = (index: number) => setReferenceVideos(prev => {
    URL.revokeObjectURL(prev[index]);
    return prev.filter((_, i) => i !== index);
  });

  const removeAsset = (index: number) => {
    setAssets(prev => prev.filter((_, i) => i !== index));
    setOriginalAssets(prev => prev.filter((_, i) => i !== index));
    setLockedAssets(prev => prev.filter((_, i) => i !== index));
    setLastVideoRef(null);
  };

  // 切换单张底图的锁定状态
  const toggleAssetLock = (index: number) => {
    setLockedAssets(prev => {
      const next = [...prev];
      next[index] = !next[index];
      return next;
    });
  };

  // 撤销功能：回退到上一次生成的视频
  const handleUndo = () => {
    if (!previousVideoUrl) return;
    // 交换当前视频和上一次视频
    const temp = videoUrl;
    setVideoUrl(previousVideoUrl);
    setPreviousVideoUrl(temp);
    setWatermarkedVideoUrl(null);
  };

  // P0 4.6：生成/轮询/水印/错误语义统一交给任务 Hook，视图与状态名保持不变
  const { isGenerating, progress, statusText, start } = useVideoGenerationTask({
    onStart: () => {
      if (videoUrl) setPreviousVideoUrl(videoUrl);
      setWatermarkedVideoUrl(null);
    },
    onResult: (result, finalPrompt) => {
      blobUrlRef.current = result.url.startsWith('blob:') ? result.url : null;
      if (result.url.startsWith('blob:')) {
        videoBlobService.markAsPersistent(result.url);
      }
      setVideoUrl(result.url);
      setLastVideoRef(result.videoRef);

      // [立即保存] 确保切换窗口时状态已持久化
      setTimeout(() => {
        try {
          const data = { prompt, assets, originalAssets, lockedAssets, aspectRatio, selectedEngine, videoUrl: result.url, watermarkedVideoUrl: null, lastVideoRef: result.videoRef, videoResolution, videoDuration, cameraFixed, videoSeed };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
          console.log('[VideoGenerator] ✅ 状态已立即保存到 localStorage');
        } catch (e) {
          console.warn('[VideoGenerator] ⚠️ localStorage 保存失败:', e);
        }
      }, 0);

      if (onVideoGenerated) {
        try { onVideoGenerated({ url: result.url, prompt: finalPrompt, videoRef: result.videoRef }); } catch (e) { console.warn('[VideoGenerator] onVideoGenerated回调失败(非致命):', e); }
      }
      console.log('[VideoGenerator] ✅ 视频生成成功，已显示给用户');
    },
    onWatermarked: (url) => setWatermarkedVideoUrl(url)
  });

  // P1-A：断页恢复——把任务成果放回播放器（不覆盖正在生成的新任务）
  const handleRestoreTask = async (task: VideoTask) => {
    if (isGenerating) return;
    const ref = task.videoRef || task.upstreamTaskId || '';
    if (ref && lastVideoRef && ref === lastVideoRef && videoUrl) return;
    try {
      const url = ref
        ? await fetchRestoredVideoUrl(String(ref))
        : (task.resultUrl || null);
      if (!url) return;
      if (videoUrl) setPreviousVideoUrl(videoUrl);
      setVideoUrl(url);
      setLastVideoRef(ref || null);
      setWatermarkedVideoUrl(null);
    } catch (error) {
      console.warn('[VideoGenerator] 恢复任务视频失败:', error);
    }
  };

  const handleGenerate = async () => {
    const finalPrompt = (assets.length >= 2
      ? `[SHOT-BY-SHOT EVOLUTION]: Evolve the scene through the ${assets.length} provided reference assets. `
      : `[MOTION GENERATION]: Generate motion from single reference. `) + (prompt || "Architectural cinematic flythrough, hyper-realistic.");

    await start({
      prompt,
      finalPrompt,
      assets,
      aspectRatio,
      instructions,
      lastVideoRef,
      modelId: engineToModelId[selectedEngine] || selectedEngine,
      videoOptions: { resolution: videoResolution, duration: displayDuration, camerafixed: cameraFixed, seed: videoSeed }
    });
  };

  const handleLocalReset = () => {
    if (window.confirm("确定要重置当前导播台吗？")) {
      localStorage.removeItem(STORAGE_KEY);
      setAssets([]);
      setOriginalAssets([]);
      setLockedAssets([]);
      setPrompt('');
      setVideoUrl(null);
      setLastVideoRef(null);
      setProgress(0);
      onReset();
    }
  };

  const handleDownload = async (e: React.MouseEvent, isPro: boolean = false) => {
    e.stopPropagation();
    if (!videoUrl) return;

    if (isPro) {
      const result = await downloadProVideo(videoUrl);
      if (!result.ok && result.message) window.alert(result.message);
      return;
    }

    const result = await downloadStandardVideo({
      videoUrl,
      watermarkedVideoUrl,
      language,
      onWatermarkStart: () => setIsWatermarkProcessing(true),
      onWatermarkEnd: () => setIsWatermarkProcessing(false),
      onWatermarked: (url) => setWatermarkedVideoUrl(url)
    });
    if (!result.ok && result.message) window.alert(result.message);
  };

  const AssetSlot = ({ current, isLocked, onToggleLock, onUpload, index, style, onRemove }: any) => {
    const displayRatio = (current && isLocked) ? aspectRatio : '16:9';
    return (
    <div
      style={style}
      className={`w-full aspect-square rounded-xl border ${current ? 'border-blue-500/30' : 'border-white/[0.06]'} bg-white/[0.03] flex flex-col overflow-hidden transition-all shrink-0`}
    >
      <div className="px-3 py-2 flex items-center justify-between border-b border-white/[0.05]">
        <span className="text-[9px] font-medium text-white/30 uppercase tracking-widest">{index !== undefined ? `分镜 ${index + 1}` : '待上传'}</span>
      </div>
      <div className={`flex-1 relative flex items-center justify-center group ${onUpload ? 'cursor-pointer' : ''}`} onClick={onUpload || undefined}>
        {current ? (
          <>
            <img src={current} className="w-full h-full object-cover" />
            {/* 悬停时显示操作按钮 */}
            <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center gap-3">
              <div className="flex items-center gap-2">
                {onRemove && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onRemove(index); }}
                    className="w-9 h-9 flex items-center justify-center rounded-xl bg-red-600/80 text-white/90 border border-transparent hover:bg-red-500 hover:text-white transition-all"
                    title="移除底图"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                )}
                {onToggleLock && (
                  <button 
                    onClick={(e) => { e.stopPropagation(); onToggleLock(index); }} 
                    className={`w-9 h-9 flex items-center justify-center rounded-xl border transition-all ${
                      isLocked 
                        ? 'bg-blue-600 text-white border-transparent shadow-lg' 
                        : 'bg-slate-800/80 text-white/60 border-transparent hover:text-white hover:bg-slate-700/80'
                    }`}
                    title={isLocked ? '已锁定 - 跟随比例裁剪' : '未锁定 - 默认 16:9'}
                  >
                    {isLocked ? (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                    ) : (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2.5} d="M8 11V7a4 4 0 0 1 8 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" /></svg>
                    )}
                  </button>
                )}
              </div>
            </div>
            {/* 锁定指示器：右上角小绿点 */}
            {isLocked && <div className="absolute top-2 right-2 w-2 h-2 bg-blue-500 rounded-full shadow-lg animate-pulse" />}
            {/* 比例标签：锁闭显示当前比例，锁开显示默认 16:9 */}
            <div className={`absolute bottom-1.5 left-1.5 px-1.5 py-0.5 backdrop-blur-sm rounded text-[8px] font-mono font-semibold select-none pointer-events-none transition-colors ${
              isLocked ? 'bg-black/60 text-blue-400/90' : 'bg-white/10 text-white/40'
            }`}>
              {displayRatio}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center opacity-20 group-hover:opacity-50 transition-opacity">
            <svg className="w-5 h-5 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
            <span className="text-[8px] font-medium uppercase tracking-wide">添加</span>
          </div>
        )}
      </div>
    </div>
    );
  };

  return (
    <div className="w-full h-full space-y-6 animate-in fade-in duration-500">
      <div className="flex items-center justify-between border-b border-white/[0.06] pb-4">
        <div className="flex items-center gap-3">
          {onBack && (
            <button type="button" onClick={onBack}
              className="shrink-0 h-9 w-9 flex items-center justify-center rounded-xl
                bg-white/[0.03] border border-white/[0.08] text-white/35
                hover:text-blue-400 hover:bg-blue-500/8 hover:border-blue-500/25
                transition-all duration-200 active:scale-95"
              title="返回对话">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          )}
          <div className="space-y-0.5">
            <h3 className="text-xl font-semibold text-white/90">动态漫游导演 <span className="text-white/30 font-normal text-base">Motion Director</span></h3>
            <p className="text-[10px] font-medium text-white/25 uppercase tracking-widest">Sequence-Based Spatial Walkthrough Engine</p>
          </div>
        </div>
        <button onClick={handleLocalReset} className="min-h-[36px] px-4 rounded-lg bg-white/[0.04] border border-white/[0.06] text-[11px] font-medium text-white/40 hover:text-white/70 hover:bg-white/8 transition-all active:scale-95">重置导播台</button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full">
        <div className="space-y-4">
          <div className="bg-white/[0.03] p-6 rounded-2xl border border-white/[0.06] space-y-6">
            <div className="space-y-3">
              <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">资产序列 / Asset Timeline (Max 9)</label>
              <div className="grid grid-cols-3 gap-4 w-full py-2 h-auto">
                {assets.map((img, i) => (
                  <AssetSlot 
                    key={`asset-${i}`} 
                    index={i} 
                    current={img} 
                    isLocked={lockedAssets[i] ?? true}
                    onToggleLock={toggleAssetLock}
                    onRemove={() => removeAsset(i)} 
                    style={{ animationDelay: `${i * 80}ms` }}
                  />
                ))}
                {assets.length < 9 && (
                  <AssetSlot 
                    key="add-slot"
                    onUpload={() => fileInputRef.current?.click()} 
                    style={{ animationDelay: `${assets.length * 80}ms` }} 
                  />
                )}
              </div>
            </div>
            
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept="image/*" multiple className="hidden" />
            <input type="file" ref={videoInputRef} onChange={handleVideoUpload} accept="video/mp4,video/quicktime" multiple className="hidden" />

            {(selectedEngine === 'SeeDance-2.0' || selectedEngine === 'SeeDance-2.0F') && (
              <div className="space-y-2">
                <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">参考视频 / Ref Video (Max 3 · MP4/MOV · 2–15s)</label>
                <div className="flex flex-wrap gap-2">
                  {referenceVideos.map((v, i) => (
                    <div key={i} className="relative w-20 h-14 rounded-lg overflow-hidden border border-white/10 bg-white/[0.03]">
                      <video src={v} className="w-full h-full object-cover" muted />
                      <button onClick={() => removeVideo(i)} className="absolute top-0.5 right-0.5 w-4 h-4 flex items-center justify-center rounded bg-black/60 text-white/70 hover:text-white">
                        <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M6 18L18 6M6 6l12 12"/></svg>
                      </button>
                    </div>
                  ))}
                  {referenceVideos.length < 3 && (
                    <button onClick={() => videoInputRef.current?.click()} className="w-20 h-14 rounded-lg border border-dashed border-white/10 bg-white/[0.02] flex flex-col items-center justify-center gap-1 hover:border-white/20 hover:bg-white/[0.04] transition-all">
                      <svg className="w-4 h-4 text-white/20" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M12 4v16m8-8H4"/></svg>
                      <span className="text-[8px] text-white/20">添加视频</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">算力引擎 / Engine</label>
              <div className="relative w-full">
                <button
                  type="button"
                  onClick={() => setShowEngineDropdown(v => !v)}
                  className="w-full flex items-center justify-between bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3 text-sm font-medium text-white/70 outline-none hover:border-white/20 transition-all cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <svg className="w-3.5 h-3.5 text-blue-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                    <span>{capabilities.engines.find(e => e.id === selectedEngine)?.label}</span>
                    <span className="text-white/30 text-[11px]">{capabilities.engines.find(e => e.id === selectedEngine)?.desc}</span>
                  </span>
                  <ChevronDown size={14} className="text-white/30 shrink-0" />
                </button>
                {showEngineDropdown && (
                  <div className="absolute z-50 w-full mt-1 bg-[#1a1a2e] border border-white/[0.1] rounded-xl overflow-hidden shadow-2xl">
                    {capabilities.engines.map((eng) => (
                      <button
                        key={eng.id}
                        type="button"
                        disabled={eng.isFrozen}
                        onClick={() => { setSelectedEngine(eng.id); setShowEngineDropdown(false); }}
                        className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-all ${eng.isFrozen ? 'opacity-40 cursor-not-allowed' : 'hover:bg-white/[0.06] cursor-pointer'} ${selectedEngine === eng.id ? 'bg-blue-600/20 engine-selected' : ''}`}
                      >
                        <svg className={`w-3.5 h-3.5 shrink-0 ${selectedEngine === eng.id ? 'text-blue-300 engine-selected-icon' : 'text-blue-400'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor"><path strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                        <span className={`text-sm font-medium ${selectedEngine === eng.id ? 'text-white/90 engine-selected-text' : 'text-white/80'}`}>{eng.label}</span>
                        <span className={`text-[11px] ${selectedEngine === eng.id ? 'text-white/60 engine-selected-desc' : 'text-white/30'}`}>{eng.desc}</span>
                        {eng.isFrozen && <span className="ml-auto text-[10px] text-white/30">开发中</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 bg-white/[0.02] border border-white/[0.06] rounded-xl">
                <span className="text-[10px] font-medium text-white/30 uppercase tracking-widest">预计时长</span>
                <span className="text-[11px] font-medium text-blue-400">
                  {videoDuration === -1 ? `Auto (~${autoCalculatedDuration}s)` : `${displayDuration}s`}
                  <span className="text-white/25 ml-1.5">| {currentEngineDetails.duration}</span>
                </span>
              </div>

              {/* 比例选择器：仅显示当前引擎支持的比例 */}
              <div className="space-y-2">
                <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">画面比例 / Aspect Ratio</label>
                <div className="flex flex-wrap gap-2">
                  {currentEngineDetails.supportedRatios.map((ratio: string) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-mono font-semibold transition-all active:scale-95 ${
                        aspectRatio === ratio
                          ? 'bg-blue-500/20 text-blue-400 border border-blue-500/40 shadow-sm shadow-blue-500/10'
                          : 'bg-white/[0.03] text-white/40 border border-white/[0.08] hover:text-white/70 hover:border-white/20 hover:bg-white/[0.05]'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>
              </div>

              {/* ===== 高级参数面板（API 可控）===== */}
              <div className="space-y-3 pt-1">
                <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">高级参数 / Advanced</label>
                <div className="grid grid-cols-2 gap-3">
                  {/* 分辨率 */}
                  <div className="space-y-1.5">
                    <span className="text-[9px] text-white/25 font-medium uppercase tracking-wider">清晰度</span>
                    <div className="flex gap-1.5">
                      {(['720p', '1080p'] as const).map(r => (
                        <button key={r} type="button" onClick={() => setVideoResolution(r)}
                          className={`flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold transition-all active:scale-95 ${
                            videoResolution === r
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
                              : 'bg-white/[0.03] text-white/40 border border-white/[0.08] hover:text-white/70 hover:border-white/20'
                          }`}>
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* 时长 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] text-white/25 font-medium uppercase tracking-wider">时长</span>
                      {videoDuration === -1 && (
                        <span className="text-[10px] font-mono text-purple-400/80">≈ {autoCalculatedDuration}s</span>
                      )}
                    </div>
                    <div className="flex gap-1.5 flex-wrap">
                      {supportedDurations.map((d: number) => (
                        <button key={d} type="button" onClick={() => setVideoDuration(d)}
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-mono font-semibold transition-all active:scale-95 ${
                            videoDuration === d
                              ? 'bg-blue-500/15 text-blue-400 border border-blue-500/40'
                              : 'bg-white/[0.03] text-white/40 border border-white/[0.08] hover:text-white/70 hover:border-white/20'
                          }`}>
                          {d}s
                        </button>
                      ))}
                      <button type="button" onClick={() => setVideoDuration(-1)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all active:scale-95 ${
                          videoDuration === -1
                            ? 'bg-purple-500/15 text-purple-400 border border-purple-500/40'
                            : 'bg-white/[0.03] text-white/40 border border-white/[0.08] hover:text-white/70 hover:border-white/20'
                        }`}>
                        Auto
                      </button>
                    </div>
                  </div>
                </div>
                {/* 镜头固定 + 种子值：单行排列 */}
                <div className="flex items-center gap-4 px-1">
                  {/* 镜头固定 Toggle */}
                  <button type="button" onClick={() => setCameraFixed(v => !v)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg text-[11px] font-medium transition-all active:scale-95 ${
                      cameraFixed
                        ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                        : 'bg-white/[0.03] text-white/40 border border-white/[0.08] hover:text-white/60 hover:border-white/15'
                    }`}>
                    {/* Toggle 指示器 */}
                    <span className={`relative w-7 h-4 rounded-full transition-colors ${cameraFixed ? 'bg-amber-500/50' : 'bg-white/15'}`}>
                      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow-sm transition-all ${cameraFixed ? 'left-3.5' : 'left-0.5'}`} />
                    </span>
                    定镜模式
                  </button>
                  {/* 种子值输入 */}
                  <div className="flex items-center gap-2 flex-1">
                    <span className="text-[9px] text-white/25 font-medium uppercase tracking-wider shrink-0">种子</span>
                    <input type="number" value={videoSeed ?? ''} onChange={(e) => {
                      const v = e.target.value;
                      setVideoSeed(v === '' ? null : parseInt(v, 10));
                    }} placeholder="随机"
                      className="flex-1 min-w-0 bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white/70 outline-none focus:border-white/20 placeholder-white/20 transition-all" />
                    {videoSeed !== null && (
                      <button type="button" onClick={() => setVideoSeed(null)} className="shrink-0 w-6 h-6 flex items-center justify-center rounded text-white/30 hover:text-red-400 hover:bg-red-500/10 transition-all">
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M6 18L18 6M6 6l12 12"/></svg>
                      </button>
                    )}
                  </div>
                </div>
              </div>

            <div className="space-y-3">
              <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">分镜描述 (Prompt)</label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                style={{ fontSize: `${fontSize}px` }}
                placeholder="例如：相机从客厅平滑推向阳台，光影随日落动态演变..."
                className="w-full h-28 bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3 outline-none focus:border-white/20 transition-all font-medium leading-relaxed text-white/70 placeholder-white/20 resize-none"
              />
            </div>

            <button onClick={handleGenerate} className={`w-full py-4 rounded-xl font-medium text-sm transition-all active:scale-95 ${isGenerating ? 'bg-red-500/80 text-white hover:bg-red-500 border border-red-500/40' : 'bg-blue-500/80 text-white hover:bg-blue-500'}`}>
              {isGenerating ? (
                <div className="flex items-center justify-center gap-3">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  <span>停止等待</span>
                  <div className="w-32 h-1.5 bg-white/20 rounded-full overflow-hidden">
                    <div className="h-full bg-red-400 rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              ) : (
                "执行分镜动态解算"
              )}
            </button>
          </div>
        </div>

        <div className="bg-white/[0.03] rounded-2xl border border-white/[0.06] flex flex-col items-center justify-center p-8 min-h-[500px] relative overflow-hidden">
            {/* 生成中状态 */}
            {isGenerating && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 backdrop-blur-sm z-20 animate-in fade-in">
                <div className="flex flex-col items-center gap-4 px-8 py-6 rounded-2xl bg-black/40 border border-white/[0.06]">
                  <svg className="w-10 h-10 text-blue-400 animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.2}>
                    <path d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <div className="w-full space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-white/70 text-xs font-medium truncate">{statusText}</p>
                      <p className="text-blue-400 text-xs font-mono tabular-nums shrink-0">{progress}%</p>
                    </div>
                    <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full transition-all duration-300 ease-out" style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                  <button
                    onClick={handleGenerate}
                    className="mt-1 px-5 py-1.5 bg-white/[0.08] hover:bg-red-500/30 hover:text-red-300 text-white/50 hover:text-red-300 text-xs font-medium rounded-lg transition-all active:scale-95 flex items-center gap-1.5"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                    取消生成
                  </button>
                </div>
              </div>
            )}
            
            {videoUrl ? (
             <div className="w-full flex flex-col items-center gap-4 animate-in fade-in duration-300">
                <div className={`relative rounded-xl overflow-hidden border border-white/10 ${aspectRatio === '9:16' ? 'h-[60vh]' : 'w-full'} shadow-2xl`}>
                  <video 
  ref={videoRef}
  src={previewVideoSrc} 
  {...(isDeveloper ? { controls: true } : { controls: false, autoPlay: true, loop: true, muted: true })}
  playsInline
  className={`w-full h-full object-cover ${isDeveloper ? '' : 'select-none'}`}
  style={{ pointerEvents: isDeveloper ? 'auto' : 'none' }}
  disablePictureInPicture={!isDeveloper}
  onContextMenu={(e) => { if (!isDeveloper) e.preventDefault(); }}
/>
                  {/* 水印叠加层：仅付费用户可见（品牌展示用，非安全防护） */}
                  {shouldShowWatermarkOverlay && (
                  <div className="absolute bottom-4 right-4 w-20 h-auto opacity-60 pointer-events-none z-10">
                    <img src="/public/LOGOkbitwater.png" className="w-full h-full object-contain" />
                  </div>
                  )}
                  {/* 非付费用户：显示"升级解锁无水印"提示 */}
                  {!isDeveloper && videoUrl && (
                    <div className="absolute top-3 left-3 px-2.5 py-1 bg-black/70 backdrop-blur-sm rounded-md text-[10px] text-white/60 font-medium pointer-events-none select-none flex items-center gap-1">
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                      预览版本 · 升级解锁高清原片
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between w-full">
                  <div className="text-[9px] font-black uppercase tracking-widest text-blue-400">
                    {t.tabs.video} {t.buttons.generate}
                  </div>
                  <div className="flex items-center gap-3">
                    {/* 撤销按钮 */}
                    <button 
                      onClick={handleUndo}
                      disabled={!previousVideoUrl}
                      className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-[12px] font-semibold transition-all active:scale-95 ${previousVideoUrl ? 'bg-white/[0.08] border border-white/15 text-white/60 hover:bg-white/15 hover:text-white/80' : 'bg-white/[0.03] border border-white/[0.06] text-white/20 cursor-not-allowed'}`}
                      title="回退上一版本"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                      </svg>
                      回退
                    </button>
                    <button 
                      onClick={handleGenerate}
                      disabled={isGenerating}
                      className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-[12px] font-semibold transition-all active:scale-95 ${isGenerating ? 'bg-white/8 text-white/40 cursor-not-allowed border border-white/10' : 'bg-gradient-to-r from-blue-500/30 to-cyan-500/30 border border-blue-500/40 text-blue-300 hover:from-blue-500/40 hover:to-cyan-500/40 hover:text-blue-200'}`}
                    >
                      <svg className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      {isGenerating ? '生成中...' : t.buttons.regenerate}
                    </button>
                    <button 
                      onClick={(e) => handleDownload(e, false)}
                      className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-[12px] font-semibold border border-white/20 text-white/70 hover:bg-white/10 hover:text-white hover:border-white/30 transition-all active:scale-95"
                      title="带水印下载"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                      </svg>
                      {t.buttons.stdDownload || '带水印'}
                    </button>
                    <button 
                      onClick={(e) => handleDownload(e, true)}
                      disabled={!isDeveloper}
                      className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-[12px] font-semibold transition-all active:scale-95 ${isDeveloper ? 'border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300' : 'border border-white/10 bg-white/5 text-white/40 cursor-not-allowed'}`}
                      title={isDeveloper ? '无水印下载' : '升级 PRO/PLUS 解锁无水印下载'}
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2-2z" />
                      </svg>
                      {isDeveloper ? (t.buttons.originalDownload || '无水印') : '无水印'}
                    </button>
                  </div>
                </div>
                {isWatermarkProcessing && (
                  <div className="text-white/40 text-[10px]">
                    {t.parameters.upscaling.replace('{size}', 'WM')}
                  </div>
                )}
             </div>
           ) : (
             <div className="flex flex-col items-center text-center opacity-30 select-none waiting-placeholder">
                <div className="mb-5">
                  <div className="w-20 h-20 border-2 border-dashed border-white/15 rounded-2xl flex items-center justify-center">
                    <svg className="w-8 h-8 text-white/20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}><path d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                  </div>
                </div>
                <p className="text-sm font-medium text-white/40">等待生成</p>
                <p className="text-xs text-white/25 mt-1.5">上传底图后点击「执行分镜动态解算」</p>
             </div>
           )}
        </div>
      </div>

      <VideoTaskList
        onRestore={handleRestoreTask}
        getHasVideo={() => Boolean(videoUrl)}
        isBusy={() => isGenerating}
        activeTaskId={activeTaskId}
        onLinkToScene={onLinkTask}
      />
    </div>
  );
};

export default VideoGenerator;
