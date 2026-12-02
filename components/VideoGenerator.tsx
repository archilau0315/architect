import React, { useState, useRef, useEffect, useMemo } from 'react';
import { GeminiService, DEFAULT_SYSTEM_PRESETS } from '../services/geminiService.ts';
import { resolveVideoCapability } from '../services/videoCapabilities.ts';
import { videoBlobService } from '../services/videoBlobService.ts';
import { downloadProVideo, downloadStandardVideo } from '../services/videoDownloadManager.ts';
import { fetchRestoredVideoUrl } from '../services/videoRestoreService.ts';
import { STORAGE_KEY, loadWorkbenchState, clearPendingReloadRef, saveWorkbenchStateSoon } from '../services/videoWorkbenchStorage.ts';
import { useMagicSchoolEnabled } from '../services/magicSchoolChannel.ts';
import { parseSupportedDurations, calculateAutoDuration } from '../services/videoDurationUtils.ts';
import { scheduleWatermarkPreload } from '../services/videoPreloadService.ts';
import { useVideoGenerationTask } from '../hooks/useVideoGenerationTask.ts';
import VideoTaskList from './VideoTaskList.tsx';
import VideoControlsPanel from './video/VideoControlsPanel.tsx';
import VideoPreviewPanel from './video/VideoPreviewPanel.tsx';
import VideoWorkbenchHeader from './video/VideoWorkbenchHeader.tsx';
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
  /** P2：外部（任务坞）请求把某个任务恢复进播放器，nonce 变化时触发 */
  restoreRequest?: { task: VideoTask; nonce: number } | null;
}

const VideoGenerator: React.FC<VideoGeneratorProps> = ({ instructions, onReset, onBack, onVideoGenerated, fontSize = 18, userTier = 'free', points, onConsumePoints, useThirdPartyGateway = false, isDeveloperMode = false, language = 'zh-CN', onBusyStateChange, appliedPrompt, onDraftChange, activeTaskId, onLinkTask, restoreRequest }) => {
  const t = getTranslation(language);
  const magicSchoolEnabled = useMagicSchoolEnabled();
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

  // [Bug修复] 依赖 referenceVideos，确保 cleanup 捕获最新值释放 Blob URL，防止内存泄漏
  useEffect(() => {
    const currentUrls = [...referenceVideos];
    return () => { currentUrls.forEach(url => URL.revokeObjectURL(url)); };
  }, [referenceVideos]);

  // 预加载 FFmpeg 和 Logo 以加快水印处理速度（动态导入，避免WASM加载失败导致组件崩溃）
  useEffect(() => scheduleWatermarkPreload(2000), []);

  // P0 4.2：按当前引擎真实能力限制图片数量与参考视频入口
  const engineCapability = useMemo(
    () => resolveVideoCapability(engineToModelId[selectedEngine])?.capability || null,
    [selectedEngine]
  );
  const multiImageSupported = engineCapability?.features?.multi_image === true;
  // 首尾帧：允许上传两张图（首帧 + 尾帧）；未开放多图参考时上限就是 2
  const firstLastFrameSupported = engineCapability?.features?.first_last_frame === true;
  const maxImages = firstLastFrameSupported && !multiImageSupported
    ? 2
    : (multiImageSupported ? (engineCapability?.max_images || 1) : 1);
  // 魔法学校：固定支持首帧 + 尾帧两张，不受原引擎单图限制
  const effectiveMaxImages = magicSchoolEnabled ? 2 : maxImages;
  const referenceSupported = engineCapability?.features?.reference_video === true && (engineCapability?.max_reference_videos || 0) > 0;
  const effectiveAssets = useMemo(() => assets.slice(0, effectiveMaxImages), [assets, effectiveMaxImages]);

  // 魔法学校只支持 4/5 秒、720P；切入时把不合法参数收敛，避免静默降级
  useEffect(() => {
    if (!magicSchoolEnabled) return;
    setVideoResolution('720p');
    setVideoDuration((prev) => (prev === 4 || prev === 5 ? prev : 5));
  }, [magicSchoolEnabled]);

  const capabilities = useMemo(() => GeminiService.getVideoModelCapabilities(effectiveAssets.length, useThirdPartyGateway), [effectiveAssets.length, useThirdPartyGateway]);

  // 获取当前选定引擎的详细信息
  const currentEngineDetails = useMemo(() => {
    return capabilities.engineDetails?.[selectedEngine] || {
      supportedRatios: ['16:9'],
      duration: '5-15s'
    };
  }, [capabilities, selectedEngine]);

  const supportedDurations = useMemo(() => parseSupportedDurations(currentEngineDetails.duration), [currentEngineDetails]);

  const autoCalculatedDuration = useMemo(() => calculateAutoDuration(supportedDurations, prompt.length, effectiveAssets.length), [supportedDurations, prompt.length, effectiveAssets.length]);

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
    // 魔法学校首尾帧画幅由参考图决定，保原图不裁剪
    if (magicSchoolEnabled) {
      setAssets(originalAssets.slice(0, 2));
      return;
    }
    let cancelled = false;
    const recrop = async () => {
      const cropped = await Promise.all(
        originalAssets.map(orig => GeminiService.cropImageToRatio(orig, aspectRatio))
      );
      if (!cancelled) setAssets(cropped);
    };
    recrop();
    return () => { cancelled = true; };
  }, [aspectRatio, magicSchoolEnabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // localStorage 防抖写入
  useEffect(() => saveWorkbenchStateSoon(() => ({
    prompt, assets, originalAssets, lockedAssets, aspectRatio, selectedEngine, videoUrl, watermarkedVideoUrl, lastVideoRef, videoResolution, videoDuration, cameraFixed, videoSeed
  })), [prompt, assets, aspectRatio, selectedEngine, videoUrl, watermarkedVideoUrl, lastVideoRef, videoResolution, videoDuration, cameraFixed, videoSeed]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    if (files.length > 0) {
      // 按当前可用槽位数裁剪底图数量（魔法学校为首帧+尾帧 2 张）
      const limit = effectiveMaxImages;
      const newOriginalAssets = originalAssets.slice(0, limit);
      const newAssets = assets.slice(0, limit);
      const newLocked = lockedAssets.slice(0, limit);
      for (const file of files) {
        if (newOriginalAssets.length >= limit) break;
        const dataUrl = await new Promise<string>((res) => {
          const r = new FileReader();
          r.onload = () => res(r.result as string);
          r.readAsDataURL(file);
        });
        // 先压缩到 1024（保留原始比例，存入 originalAssets）
        const compressed = await GeminiService.compressImage(dataUrl);
        newOriginalAssets.push(compressed);
        // 魔法学校首尾帧由参考图自身决定画幅，不再裁剪；其余引擎按当前比例裁剪
        const prepared = magicSchoolEnabled ? compressed : await GeminiService.cropImageToRatio(compressed, aspectRatio);
        newAssets.push(prepared);
        newLocked.push(true); // 新上传默认锁定
      }
      setOriginalAssets(newOriginalAssets);
      setAssets(newAssets);
      setLockedAssets(newLocked);
      setLastVideoRef(null);
    }
    e.target.value = '';
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    if (referenceSupported && files.length > 0) {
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
  const { isGenerating, progress, statusText, start, setIsGenerating, setProgress, setStatusText } = useVideoGenerationTask({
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

  // 更新导航栏模型状态（必须在 Hook 之后声明，避免提前使用 isGenerating）
  useEffect(() => {
    onBusyStateChange?.(isGenerating);
  }, [isGenerating, onBusyStateChange]);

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

  // P2：任务坞请求恢复时，复用同一套恢复逻辑
  useEffect(() => {
    if (!restoreRequest) return;
    void handleRestoreTask(restoreRequest.task);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreRequest?.nonce]);

  const handleGenerate = async () => {
    // 非付费用户不得使用收费视频模型；魔法学校试用视频不受此限
    const paidTiers = ['basic', 'pro', 'plus', 'beta', 'dev'];
    const paidUser = paidTiers.includes(String(userTier).toLowerCase()) || isDeveloperMode;
    if (!magicSchoolEnabled && !paidUser) {
      alert(language.startsWith('en')
        ? 'Video models are available to paying users only. Turn on Magic School for a free trial.'
        : '视频模型仅对已充值用户开放。可先开启左侧「魔法学校」，免费试用视频。');
      return;
    }

    const finalPrompt = (effectiveAssets.length >= 2
      ? `[SHOT-BY-SHOT EVOLUTION]: Evolve the scene through the ${effectiveAssets.length} provided reference assets. `
      : `[MOTION GENERATION]: Generate motion from single reference. `) + (prompt || "Architectural cinematic flythrough, hyper-realistic.");

    await start({
      prompt,
      finalPrompt,
      assets: effectiveAssets,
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

  return (
    <div className="w-full h-full space-y-6 animate-in fade-in duration-500">
      <VideoWorkbenchHeader onBack={onBack} onReset={handleLocalReset} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full">
        <VideoControlsPanel
          assets={effectiveAssets}
          lockedAssets={lockedAssets}
          aspectRatio={aspectRatio}
          toggleAssetLock={toggleAssetLock}
          removeAsset={removeAsset}
          fileInputRef={fileInputRef}
          handleFileUpload={handleFileUpload}
          videoInputRef={videoInputRef}
          handleVideoUpload={handleVideoUpload}
          selectedEngine={selectedEngine}
          magicEnabled={magicSchoolEnabled}
          referenceVideos={referenceVideos}
          removeVideo={removeVideo}
          capabilities={capabilities}
          showEngineDropdown={showEngineDropdown}
          setShowEngineDropdown={setShowEngineDropdown}
          setSelectedEngine={setSelectedEngine}
          videoDuration={videoDuration}
          autoCalculatedDuration={autoCalculatedDuration}
          displayDuration={displayDuration}
          currentEngineDetails={currentEngineDetails}
          setAspectRatio={setAspectRatio}
          fontSize={fontSize}
          videoResolution={videoResolution}
          setVideoResolution={setVideoResolution}
          supportedDurations={magicSchoolEnabled ? [4, 5] : supportedDurations}
          setVideoDuration={setVideoDuration}
          cameraFixed={cameraFixed}
          setCameraFixed={setCameraFixed}
          videoSeed={videoSeed}
          setVideoSeed={setVideoSeed}
          prompt={prompt}
          setPrompt={setPrompt}
          handleGenerate={handleGenerate}
          isGenerating={isGenerating}
          progress={progress}
          maxImages={effectiveMaxImages}
          multiImageSupported={multiImageSupported || magicSchoolEnabled}
          referenceSupported={referenceSupported}
        />

        <VideoPreviewPanel
          isGenerating={isGenerating}
          progress={progress}
          statusText={statusText}
          onGenerate={handleGenerate}
          videoUrl={videoUrl}
          previewVideoSrc={previewVideoSrc}
          videoRef={videoRef}
          aspectRatio={aspectRatio}
          isDeveloper={isDeveloper}
          shouldShowWatermarkOverlay={shouldShowWatermarkOverlay}
          isWatermarkProcessing={isWatermarkProcessing}
          previousVideoUrl={previousVideoUrl}
          onUndo={handleUndo}
          onDownload={handleDownload}
          t={t}
        />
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
