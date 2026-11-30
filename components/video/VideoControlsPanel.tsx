import React from 'react';
import { ChevronDown, Lock } from 'lucide-react';
import { AssetSlot } from './AssetSlot.tsx';

/**
 * 视频生成左侧控制区（从 VideoGenerator 拆出）
 * DOM、样式与交互保持原样；仅新增多图/参考视频的能力提示与限制。
 */

interface EngineItem {
  id: string;
  label: string;
  desc: string;
  isFrozen?: boolean;
}

export interface VideoControlsPanelProps {
  assets: string[];
  lockedAssets: boolean[];
  aspectRatio: string;
  toggleAssetLock: (index: number) => void;
  removeAsset: (index: number) => void;
  fileInputRef: React.RefObject<HTMLInputElement>;
  handleFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  videoInputRef: React.RefObject<HTMLInputElement>;
  handleVideoUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  selectedEngine: string;
  /** 魔法学校开关：开启后冻结引擎选择，统一显示 Magic */
  magicEnabled?: boolean;
  referenceVideos: string[];
  removeVideo: (index: number) => void;
  capabilities: { engines: EngineItem[]; engineDetails?: Record<string, any> };
  showEngineDropdown: boolean;
  setShowEngineDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedEngine: React.Dispatch<React.SetStateAction<string>>;
  videoDuration: number;
  autoCalculatedDuration: number;
  displayDuration: number;
  currentEngineDetails: { supportedRatios: string[]; duration: string };
  setAspectRatio: React.Dispatch<React.SetStateAction<string>>;
  fontSize: number;
  videoResolution: '720p' | '1080p';
  setVideoResolution: React.Dispatch<React.SetStateAction<'720p' | '1080p'>>;
  supportedDurations: number[];
  setVideoDuration: React.Dispatch<React.SetStateAction<number>>;
  cameraFixed: boolean;
  setCameraFixed: React.Dispatch<React.SetStateAction<boolean>>;
  videoSeed: number | null;
  setVideoSeed: React.Dispatch<React.SetStateAction<number | null>>;
  prompt: string;
  setPrompt: React.Dispatch<React.SetStateAction<string>>;
  handleGenerate: () => void;
  isGenerating: boolean;
  progress: number;
  /** 当前模型允许的图片数量上限 */
  maxImages: number;
  /** 当前模型是否支持多图 */
  multiImageSupported: boolean;
  /** 当前模型是否支持参考视频 */
  referenceSupported: boolean;
}

export const VideoControlsPanel: React.FC<VideoControlsPanelProps> = ({
  assets,
  lockedAssets,
  aspectRatio,
  toggleAssetLock,
  removeAsset,
  fileInputRef,
  handleFileUpload,
  videoInputRef,
  handleVideoUpload,
  selectedEngine,
  magicEnabled = false,
  referenceVideos,
  removeVideo,
  capabilities,
  showEngineDropdown,
  setShowEngineDropdown,
  setSelectedEngine,
  videoDuration,
  autoCalculatedDuration,
  displayDuration,
  currentEngineDetails,
  setAspectRatio,
  fontSize,
  videoResolution,
  setVideoResolution,
  supportedDurations,
  setVideoDuration,
  cameraFixed,
  setCameraFixed,
  videoSeed,
  setVideoSeed,
  prompt,
  setPrompt,
  handleGenerate,
  isGenerating,
  progress,
  maxImages,
  multiImageSupported,
  referenceSupported
}) => {
  return (
    <div className="space-y-4">
      <div className="bg-white/[0.03] p-6 rounded-2xl border border-white/[0.06] space-y-6">
        <div className="space-y-3">
          <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">
            {magicEnabled ? '参考帧 / Frames（首帧 · 尾帧）' : `资产序列 / Asset Timeline (Max ${maxImages})`}
          </label>
          {magicEnabled ? (
            <div className="grid grid-cols-2 gap-3">
              {[0, 1].map((idx) => {
                const img = assets[idx];
                const label = idx === 0 ? '首帧 / First frame' : '尾帧 / Last frame';
                return (
                  <div key={idx} className="space-y-1.5">
                    <span className="text-[10px] text-white/35">{label}</span>
                    {img ? (
                      <div className="relative aspect-video rounded-lg overflow-hidden border border-white/10 bg-white/[0.03]">
                        <img src={img} alt={label} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeAsset(idx)}
                          className="absolute top-1 right-1 w-5 h-5 flex items-center justify-center rounded bg-black/60 text-white/70 hover:text-white"
                          aria-label={`移除${label}`}
                        >
                          <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={idx > assets.length}
                        onClick={() => fileInputRef.current?.click()}
                        className={`w-full aspect-video rounded-lg border border-dashed flex flex-col items-center justify-center gap-1 transition-all ${
                          idx > assets.length
                            ? 'border-white/10 opacity-30 cursor-not-allowed'
                            : 'border-white/15 hover:border-white/30 hover:bg-white/[0.03]'
                        }`}
                      >
                        <svg className="w-4 h-4 text-white/25" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                        <span className="text-[10px] text-white/30">添加{idx === 0 ? '首帧' : '尾帧'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <>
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
                    aspectRatio={aspectRatio}
                  />
                ))}
                {assets.length < maxImages && (
                  <AssetSlot
                    key="add-slot"
                    onUpload={() => fileInputRef.current?.click()}
                    style={{ animationDelay: `${assets.length * 80}ms` }}
                    aspectRatio={aspectRatio}
                  />
                )}
              </div>
              {!multiImageSupported && (
                <p className="text-[10px] text-white/25 leading-relaxed">
                  当前模型仅支持 1 张参考图 / This model supports a single reference image only
                </p>
              )}
            </>
          )}
          {magicEnabled && (
            <p className="text-[10px] text-white/25 leading-relaxed">
              只传首帧也能生成；同时传尾帧则由首帧过渡到尾帧 / First frame alone works; adding a last frame creates a transition
            </p>
          )}
        </div>

        <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept="image/*" multiple={!magicEnabled} className="hidden" />
        <input type="file" ref={videoInputRef} onChange={handleVideoUpload} accept="video/mp4,video/quicktime" multiple className="hidden" />

        {referenceSupported ? (
          <div className="space-y-2">
            <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">参考视频 / Ref Video (Max 3 · MP4/MOV · 2–15s)</label>
            <div className="flex flex-wrap gap-2">
              {referenceVideos.map((v, i) => (
                <div key={i} className="relative w-20 h-14 rounded-lg overflow-hidden border border-white/10 bg-white/[0.03]">
                  <video src={v} className="w-full h-full object-cover" muted />
                  <button onClick={() => removeVideo(i)} className="absolute top-0.5 right-0.5 w-4 h-4 flex items-center justify-center rounded bg-black/60 text-white/70 hover:text-white">
                    <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                </div>
              ))}
              {referenceVideos.length < 3 && (
                <button onClick={() => videoInputRef.current?.click()} className="w-20 h-14 rounded-lg border border-dashed border-white/10 bg-white/[0.02] flex flex-col items-center justify-center gap-1 hover:border-white/20 hover:bg-white/[0.04] transition-all">
                  <svg className="w-4 h-4 text-white/20" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                  <span className="text-[8px] text-white/20">添加视频</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[10px] text-white/25 leading-relaxed">
            当前模型暂不支持参考视频 / Reference video is not supported by this model
          </p>
        )}

        <div className="space-y-3">
          <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">算力引擎 / Engine</label>
          {magicEnabled ? (
            <div className="w-full flex items-center justify-between bg-[#a855f7]/10 border border-[#a855f7]/40 rounded-xl px-4 py-3">
              <span className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-[#c4b5fd] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                <span className="text-sm font-semibold text-[#d8b4fe]">Magic</span>
                <span className="text-white/30 text-[11px]">720P · 4/5s</span>
              </span>
              <Lock size={13} className="text-[#c4b5fd]/70 shrink-0" />
            </div>
          ) : (
          <div className="relative w-full">
            <button
              type="button"
              onClick={() => setShowEngineDropdown(v => !v)}
              className="w-full flex items-center justify-between bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3 text-sm font-medium text-white/70 outline-none hover:border-white/20 transition-all cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-blue-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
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
                    <svg className={`w-3.5 h-3.5 shrink-0 ${selectedEngine === eng.id ? 'text-blue-300 engine-selected-icon' : 'text-blue-400'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor"><path strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                    <span className={`text-sm font-medium ${selectedEngine === eng.id ? 'text-white/90 engine-selected-text' : 'text-white/80'}`}>{eng.label}</span>
                    <span className={`text-[11px] ${selectedEngine === eng.id ? 'text-white/60 engine-selected-desc' : 'text-white/30'}`}>{eng.desc}</span>
                    {eng.isFrozen && <span className="ml-auto text-[10px] text-white/30">开发中</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
          )}
          <div className="flex items-center justify-between px-4 py-2.5 bg-white/[0.02] border border-white/[0.06] rounded-xl">
            <span className="text-[10px] font-medium text-white/30 uppercase tracking-widest">预计时长</span>
            <span className="text-[11px] font-medium text-blue-400">
              {videoDuration === -1 ? `Auto (~${autoCalculatedDuration}s)` : `${displayDuration}s`}
              <span className="text-white/25 ml-1.5">| {magicEnabled ? '4s / 5s' : currentEngineDetails.duration}</span>
            </span>
          </div>

          {/* 比例选择器：仅显示当前引擎支持的比例；魔法学校首尾帧模式下画幅跟随图片 */}
          {(!magicEnabled || assets.length === 0) ? (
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
          ) : (
            <p className="text-[10px] text-white/25 leading-relaxed">
              画幅跟随参考帧，无需选择 / Aspect ratio follows the reference frames
            </p>
          )}
        </div>

        {/* ===== 高级参数面板（API 可控）===== */}
        <div className="space-y-3 pt-1">
          <label className="text-[10px] font-medium text-white/30 uppercase tracking-widest">高级参数 / Advanced</label>
          <div className="grid grid-cols-2 gap-3">
            {/* 分辨率 */}
            <div className="space-y-1.5">
              <span className="text-[9px] text-white/25 font-medium uppercase tracking-wider">清晰度</span>
              <div className="flex gap-1.5">
                {(magicEnabled ? (['720p'] as const) : (['720p', '1080p'] as const)).map(r => (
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
              {magicEnabled && (
                <span className="text-[9px] text-white/20">Magic 固定 720P / Fixed at 720P</span>
              )}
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
                {!magicEnabled && (
                  <button type="button" onClick={() => setVideoDuration(-1)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all active:scale-95 ${
                      videoDuration === -1
                        ? 'bg-purple-500/15 text-purple-400 border border-purple-500/40'
                        : 'bg-white/[0.03] text-white/40 border border-white/[0.08] hover:text-white/70 hover:border-white/20'
                    }`}>
                    Auto
                  </button>
                )}
              </div>
            </div>
          </div>
          {/* 镜头固定 + 种子值：单行排列；Magic 不支持，直接隐藏 */}
          {!magicEnabled && (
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
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              )}
            </div>
          </div>
          )}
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
  );
};

export default VideoControlsPanel;
