import { useCallback, useEffect, useRef, useState } from 'react';
import { GeminiService } from '../services/geminiService.ts';
import { Ph8UsageService } from '../services/ph8UsageService.ts';
import { videoBlobService } from '../services/videoBlobService.ts';

/**
 * 视频任务状态 Hook（P0 4.6）
 * 只负责提交、进度、停止等待、水印与错误语义；不改变任何界面结构。
 */

export interface VideoTaskRequest {
  prompt: string;
  finalPrompt: string;
  assets: string[];
  aspectRatio: string;
  instructions: any;
  lastVideoRef: any;
  modelId: string;
  videoOptions: { resolution: string; duration: number; camerafixed: boolean; seed: number | null };
}

export interface VideoTaskResult {
  url: string;
  videoRef?: string;
}

interface UseVideoGenerationTaskOptions {
  onStart?: () => void;
  onResult?: (result: VideoTaskResult, finalPrompt: string, request: VideoTaskRequest) => void;
  onWatermarked?: (url: string | null) => void;
}

export const useVideoGenerationTask = (options: UseVideoGenerationTaskOptions) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('解算引擎运行中');

  const generatingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const optionsRef = useRef(options);
  useEffect(() => { optionsRef.current = options; });

  const updateStatusByProgress = useCallback((p: number) => {
    setProgress(p);
    if (p < 15) setStatusText('正在分析场景...');
    else if (p < 35) setStatusText('正在构建3D模型...');
    else if (p < 55) setStatusText('正在计算光影...');
    else if (p < 75) setStatusText('正在渲染帧序列...');
    else if (p < 95) setStatusText('正在合成视频...');
    else setStatusText('即将完成...');
  }, []);

  /** 停止本地等待：上游没有取消接口，不宣称任务已取消 */
  const stop = useCallback(() => {
    abortRef.current?.abort();
    generatingRef.current = false;
    setIsGenerating(false);
    setStatusText('已停止等待（上游任务如已创建仍可能继续）');
  }, []);

  const start = useCallback(async (request: VideoTaskRequest) => {
    if (generatingRef.current) {
      stop();
      return;
    }

    generatingRef.current = true;
    setIsGenerating(true);
    setProgress(0);
    setStatusText('正在初始化引擎...');
    optionsRef.current.onStart?.();

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await GeminiService.generateVideo(
        request.finalPrompt,
        request.assets,
        request.aspectRatio,
        request.instructions,
        controller.signal,
        request.lastVideoRef,
        request.modelId,
        updateStatusByProgress,
        request.videoOptions
      );

      setProgress(100);
      optionsRef.current.onResult?.(result, request.finalPrompt, request);

      // 水印处理：完全非致命，失败不影响已显示的视频
      setTimeout(async () => {
        try {
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('水印处理超时')), 30000)
          );
          const { VideoWatermarkUtils } = await import('../services/videoWatermarkService');
          const watermarkResult = await Promise.race([
            VideoWatermarkUtils.addWatermark(result.url),
            timeoutPromise
          ]);
          if (watermarkResult.objectUrl.startsWith('blob:')) {
            videoBlobService.markAsPersistent(watermarkResult.objectUrl);
          }
          optionsRef.current.onWatermarked?.(watermarkResult.objectUrl);
          console.log('[VideoGenerator] ✅ 水印添加成功');
        } catch (error) {
          console.warn('[VideoGenerator] ⚠️ 水印添加失败(非致命，视频已正常显示):', (error as Error)?.message || error);
          optionsRef.current.onWatermarked?.(null);
        }
      }, 1000);

      // 查询后端已扣费用，仅用于展示
      setTimeout(async () => {
        try {
          let userId = 'guest';
          try {
            const sessionData = localStorage.getItem('architect-invite-session');
            if (sessionData) {
              const parsed = JSON.parse(sessionData);
              userId = parsed.userId || parsed.email || 'guest';
            }
          } catch (e) { /* 获取用户ID失败不影响主流程 */ }

          const usage = await Ph8UsageService.getLatestUsage(userId);
          if (usage.success && usage.data) {
            console.log('[VideoGenerator] 🎬 PH8视频费用(后端已扣)', {
              requestId: usage.data.request_id,
              actualCost: usage.data.actual_cost,
              pointsCost: usage.data.points_cost,
              tokens: { prompt: usage.data.prompt_tokens, completion: usage.data.completion_tokens, total: usage.data.total_tokens },
              model: usage.data.model_id
            });
          }
        } catch (err) {
          console.warn('[VideoGenerator] 获取视频费用日志失败(非致命):', err);
        }
      }, 800);
    } catch (err: any) {
      console.error('[VideoGenerator] ❌ 视频生成失败:', err?.message || err);
      console.error('[VideoGenerator] 错误详情:', JSON.stringify(err, Object.getOwnPropertyNames(err)));

      const isStopped = err?.name === 'AbortError' || err?.code === 'VIDEO_STOPPED';
      if (isStopped) {
        console.log('[VideoGenerator] 用户停止等待');
        setStatusText('已停止等待');
      } else {
        const errorHint = err?.message || err?.error?.message || '未知错误';
        const taskId = err?.taskId as string | undefined;
        const isTimeout = err?.code === 'VIDEO_TASK_TIMEOUT';

        // 结果未知时保留任务 ID，避免任务记录凭空消失
        if (taskId) {
          try {
            localStorage.setItem('ARCHITECT_VIDEO_PENDING_TASK', JSON.stringify({
              taskId,
              model: request.modelId,
              createdAt: Date.now()
            }));
          } catch (e) { /* 本地保存失败不影响提示 */ }
          console.warn('[VideoGenerator] 任务结果未知，已保留任务 ID:', taskId);
        }

        const isNetwork = errorHint.includes('fetch') || errorHint.includes('network') || errorHint.includes('timeout');
        const isPH8 = errorHint.includes('ph8') || errorHint.includes('502') || errorHint.includes('503');

        let detailMsg = '';
        if (isNetwork) detailMsg = '\n\n可能原因：网络连接不稳定，请检查网络后重试';
        else if (isPH8) detailMsg = '\n\n可能原因：视频服务暂时繁忙，请稍后重试';
        else if (errorHint.includes('Watermark') || errorHint.includes('watermark')) detailMsg = '\n\n注意：视频已生成成功，仅水印处理失败';
        else if (errorHint.includes('balance') || errorHint.includes('积分')) detailMsg = '\n\n可能原因：积分余额不足';

        const taskMsg = taskId ? `\n\n任务 ID：${taskId}\n结果可能仍在上游处理，请稍后再查看。` : '';
        alert(`${isTimeout ? '任务超时' : '视频生成失败'}：${errorHint}${detailMsg}${taskMsg}\n\n详细信息请查看 F12 控制台`);
      }
    } finally {
      generatingRef.current = false;
      setIsGenerating(false);
    }
  }, [stop, updateStatusByProgress]);

  // 恢复历史任务等场景需要直接控制加载态，保留最小 setter 出口
  return { isGenerating, progress, statusText, start, stop, setIsGenerating, setProgress, setStatusText };
};
