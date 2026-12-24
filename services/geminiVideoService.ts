import {
  useThirdPartyGateway,
  getAI,
  getProxiedUrl,
  fetchWithRetry
} from "./geminiCore.ts";
import { listVideoEngines, getMultiImageRatios, resolveVideoCapability, validateVideoRequest } from "./videoCapabilities.ts";
import { isMagicSchoolEnabled } from "./magicSchoolChannel.ts";
import { createAgnesVideo, getAgnesVideo, getApiBase } from "./agnesProvider.ts";

const AGNES_POLL_MS = 2000;
const AGNES_TIMEOUT_MS = 5 * 60 * 1000;
const AGNES_OK = new Set(['success', 'succeeded', 'completed', 'done']);
const AGNES_FAIL = new Set(['failed', 'error', 'cancelled']);

/**
 * 魔法学校视频：把 Agnes 异步任务包装成与原视频链路一致的返回值。
 * 首帧 / 尾帧按顺序取前两张参考图；文本模式保留画幅。
 */
async function generateAgnesVideoCompat(params: {
  prompt: string;
  assets: string[];
  aspectRatio: string;
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
  videoOptions?: { resolution: string; duration: number; camerafixed: boolean; seed: number | null };
}): Promise<{ url: string; videoRef: string }> {
  const { prompt, assets, aspectRatio, signal, onProgress, videoOptions } = params;
  const mode = assets.length > 0 ? 'keyframe' : 'text';
  const seconds = videoOptions?.duration === 4 || videoOptions?.duration === 5 ? videoOptions.duration : 5;

  const created = await createAgnesVideo({
    prompt,
    mode,
    seconds,
    aspectRatio: mode === 'text' ? aspectRatio : undefined,
    firstFrame: assets[0],
    lastFrame: assets[1],
    signal
  });
  onProgress?.(Math.max(5, Math.min(95, created.progress || 5)));

  const deadline = Date.now() + AGNES_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (signal?.aborted) {
      const aborted: any = new Error('AbortError');
      aborted.name = 'AbortError';
      throw aborted;
    }
    await new Promise((resolve) => setTimeout(resolve, AGNES_POLL_MS));

    const remote = await getAgnesVideo(created.videoId, created.model, signal);
    if (remote.url && AGNES_OK.has(remote.status)) {
      onProgress?.(100);
      // 走同域代理：上游视频域无 CORS 头，前端 ffmpeg 取不到数据就无法加水印
      const proxied = `${getApiBase()}/api/agnes/videos/proxy?url=${encodeURIComponent(remote.url)}`;
      return { url: proxied, videoRef: created.videoId };
    }
    if (AGNES_FAIL.has(remote.status)) {
      const failed: any = new Error(remote.error || '视频生成失败');
      failed.code = 'VIDEO_GENERATION_FAILED';
      failed.taskId = created.videoId;
      throw failed;
    }
    if (typeof remote.progress === 'number') {
      onProgress?.(Math.max(5, Math.min(95, remote.progress)));
    }
  }

  const timeout: any = new Error('Agnes 视频生成超时');
  timeout.code = 'VIDEO_TASK_TIMEOUT';
  timeout.taskId = created.videoId;
  throw timeout;
}

/**
 * 视频任务终态错误（P0 4.3）
 * failed / 超时属于终态，必须立即停止轮询，不能被通用 catch 当成可重试错误。
 */
class VideoTaskError extends Error {
  code: string;
  taskId?: string;
  constructor(code: string, message: string, taskId?: string) {
    super(message);
    this.name = 'VideoTaskError';
    this.code = code;
    this.taskId = taskId;
  }
}

/**
 * 按能力配置构造视频请求体（P0 4.1）
 * 比例、时长、分辨率以 config/video_capabilities.json 为准；不支持时直接抛错，不再静默改写。
 */
const buildVideoRequestPayload = (
  modelId: string,
  prompt: string,
  assets: string[],
  aspectRatio: string,
  videoOptions?: { resolution: string; duration: number; camerafixed: boolean; seed: number | null }
) => {
  const opt = videoOptions || { resolution: '', duration: 5, camerafixed: false, seed: null };
  const effectiveAssets = assets.filter(Boolean);
  const capability = resolveVideoCapability(modelId)?.capability;
  const requestedDuration = opt.duration ?? 5;
  const requestedResolution = (opt.resolution === '720p' || opt.resolution === '1080p') ? opt.resolution : '1080p';
  const validated = capability
    ? validateVideoRequest(capability, {
        aspectRatio,
        duration: requestedDuration,
        resolution: requestedResolution,
        assetCount: effectiveAssets.length
      })
    : { ratio: aspectRatio, duration: requestedDuration, resolution: requestedResolution };

  const payload: Record<string, unknown> = {
    model: modelId,
    prompt,
    duration: validated.duration,
    resolution: validated.resolution,
    ratio: validated.ratio,
    watermark: false
  };
  if (opt.camerafixed === true) payload.camerafixed = true;
  if (typeof opt.seed === 'number' && opt.seed > 0) payload.seed = Math.floor(opt.seed);
  // 首尾帧：按官方协议用 content 数组标注 first_frame / last_frame，画幅跟随图片
  if (capability?.features.first_last_frame === true && effectiveAssets.length >= 2) {
    payload.content = [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: effectiveAssets[0] }, role: 'first_frame' },
      { type: 'image_url', image_url: { url: effectiveAssets[1] }, role: 'last_frame' }
    ];
    delete payload.ratio;
  } else if (effectiveAssets.length > 0) {
    payload.image = effectiveAssets[0];
  }
  if (capability && effectiveAssets.length > capability.max_images) {
    console.warn(`[Video Capability] ${modelId} 最多支持 ${capability.max_images} 张图片，超出的素材不会发送`);
  }
  return payload;
};

/**
 * 统一视频错误语义（P0 4.3）
 * - 用户停止等待：name=AbortError、code=VIDEO_STOPPED
 * - 上游失败/超时：保留 code 与 taskId，便于界面给出可追踪提示
 */
const toVideoGenerationError = (err: any): Error => {
  if (err?.name === 'AbortError' || err?.message === 'AbortError') {
    const aborted: any = new Error('已停止等待，上游任务可能仍在处理');
    aborted.name = 'AbortError';
    aborted.code = 'VIDEO_STOPPED';
    return aborted;
  }
  const wrapped: any = new Error(
    err?.code === 'VIDEO_TASK_TIMEOUT'
      ? err.message
      : err?.message?.includes('Gateway returned no video URL')
        ? '视频生成失败：网关未返回视频链接'
        : `视频生成失败：${err?.message || '未知错误'}`
  );
  wrapped.code = err?.code || 'VIDEO_GENERATION_FAILED';
  wrapped.taskId = err?.taskId;
  return wrapped;
};

export function getVideoModelCapabilities(assetCount: number, _gatewayEnabled: boolean) {
  // 统一读取 config/video_capabilities.json，界面选项与真实请求保持一致
  const engines = listVideoEngines(assetCount);
  const defaultEngine = engines[0];
  const multiImageRatios = getMultiImageRatios();
  const supportedRatios = assetCount >= 2 ? multiImageRatios : (defaultEngine?.supportedRatios || ['16:9']);

  return {
    engines,
    supportedRatios,
    engineDetails: engines.reduce((acc: Record<string, { supportedRatios: string[]; duration: string }>, engine) => {
      acc[engine.id] = {
        supportedRatios: assetCount >= 2 ? multiImageRatios : (engine.supportedRatios || ['16:9']),
        duration: engine.duration
      };
      return acc;
    }, {})
  };
}

export async function generateVideo(prompt: string, assets: string[], aspectRatio: string, instructions: any, signal?: AbortSignal, lastVideo?: any, engineId?: string, onProgress?: (progress: number) => void, videoOptions?: { resolution: string; duration: number; camerafixed: boolean; seed: number | null }) {
  // 魔法学校开关：静默走 Agnes 异步任务，界面、进度与结果位置不变
  if (isMagicSchoolEnabled()) {
    return generateAgnesVideoCompat({ prompt, assets, aspectRatio, signal, onProgress, videoOptions });
  }

  // 确定要使用的模型 ID（实际发送给 API 的模型标识）
  const remoteModelId = engineId || 'doubao-seedance-1-0-pro-fast-251015';

  // P1-A：客户端请求 ID，后端按「用户 + ID」幂等，避免网络重试产生重复任务
  const clientRequestId = (() => {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    } catch { /* 忽略 */ }
    return `cr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  })();

  // 如果 useThirdPartyGateway 为 true，强制使用 PH8 网关
  // 这确保视频生成不依赖前端 API Key，直接通过后端代理转发
  if (useThirdPartyGateway) {
    console.log(`[Video Gateway] Using PH8 Video API (forced mode)`);
    try {
      const proxiedUrl = getProxiedUrl('https://wellai.cc');

      console.log(`[Video Gateway] Model: ${remoteModelId}, Endpoint: ${proxiedUrl}/videos`);

      const processVideoUrl = async (videoUrl: string, vVideoId: string, vProxiedUrl: string): Promise<{ url: string; videoRef: string }> => {
        const trustedDomains = ['wellai.cc', 'doubao.com', 'bytedance.com', 'cdn'];
        const isTrustedUrl = trustedDomains.some(domain => videoUrl.includes(domain));
        const isInvalidUrl = videoUrl.includes('your-domain') || videoUrl.includes('example.com') || !videoUrl.startsWith('http');

        if (isTrustedUrl && !isInvalidUrl) {
          console.log(`[Video Gateway] Video ready: ${videoUrl}`);
          return { url: videoUrl, videoRef: vVideoId };
        }

        console.log(`[Video Gateway] 视频 URL 无效或未知，通过后端下载...`, { videoUrl });
        try {
          const contentResponse = await fetchWithRetry(`${vProxiedUrl}/videos/${vVideoId}/content`, {
            method: 'GET',
          }, 0);
          if (contentResponse.ok) {
            const arrayBuffer = await contentResponse.arrayBuffer();
            const contentType = contentResponse.headers.get('content-type') || 'video/mp4';
            const blob = new Blob([arrayBuffer], { type: contentType });
            const objectUrl = URL.createObjectURL(blob);
            console.log(`[Video Gateway] 视频已下载为 blob: ${objectUrl}`);
            return { url: objectUrl, videoRef: vVideoId };
          }
        } catch (e) {
          console.warn(`[Video Gateway] 后端下载失败: ${(e as Error).message}`);
        }
        return { url: videoUrl, videoRef: vVideoId };
      };

      // 构建请求体（比例/时长/分辨率以能力配置为准，不支持时明确报错）
      const requestBody = buildVideoRequestPayload(remoteModelId, prompt, assets, aspectRatio, videoOptions);
      requestBody.client_request_id = clientRequestId;

      console.log(`[Video Gateway] Request body:`, JSON.stringify({
        model: requestBody.model,
        prompt: String(requestBody.prompt || '').substring(0, 50),
        duration: requestBody.duration,
        resolution: requestBody.resolution,
        ratio: requestBody.ratio,
        hasImage: !!requestBody.image
      }));

      // 创建视频任务（使用fetchWithRetry自动注入x-user-id头）
      const createResponse = await fetchWithRetry(`${proxiedUrl}/videos`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
          // Authorization 头由后端代理自动添加
        },
        body: JSON.stringify(requestBody),
        signal
      }, 1); // 1次重试，避免超时等待太久

      const responseText = await createResponse.text().catch(() => '');
      let task: any = null;

      try {
        task = JSON.parse(responseText);
      } catch (e) {
        // 解析失败
      }

      // 检查是否成功创建了任务（即使状态码不是 200）
      if (task && task.id && (task.status === 'queued' || task.status === 'in_progress' || task.status === 'completed')) {
        console.log(`[Video Gateway] Task created successfully (status ${createResponse.status}):`, task.id);
      } else if (!createResponse.ok) {
        // 真正的错误
        console.error(`[Video Gateway] Error response:`, {
          status: createResponse.status,
          statusText: createResponse.statusText,
          body: responseText
        });
        throw new Error(`Gateway Error (${createResponse.status}): ${responseText || createResponse.statusText}`);
      }

      if (!task || !task.id) {
        throw new Error(`Gateway returned invalid response: ${responseText}`);
      }
      const videoId = task.id;

      console.log(`[Video Gateway] Task created: ${videoId}, Status: ${task.status}`);

      // 轮询任务状态
      let status = task.status;
      let progress = task.progress || 0;
      let retryCount = 0;
      const maxRetries = 60; // 最多重试 60 次（约 3 分钟）

      // 检查任务创建响应中是否已经包含视频 URL
      if (task.url || task.video_url || task.content_url || task.data?.url) {
        const videoUrl = task.url || task.video_url || task.content_url || task.data?.url;
        console.log(`[Video Gateway] Video ready from initial response: ${videoUrl}`);
        return processVideoUrl(videoUrl, videoId, proxiedUrl);
      }

      while ((status === "in_progress" || status === "queued") && retryCount < maxRetries) {
        if (signal?.aborted) throw new Error("AbortError");

        await new Promise(resolve => setTimeout(resolve, 5000)); // 每 5 秒检查一次
        retryCount++;

        try {
          // 尝试多种状态查询端点格式（使用fetchWithRetry自动注入x-user-id头）
          let statusData: any = null;

          // ph8 视频 API 使用 openai/v1 路径进行状态查询
          const openaiProxiedUrl = getProxiedUrl('https://wellai.cc', true);

          // 格式1: GET /videos/{id} (使用 openai 路径)
          let statusResponse = await fetchWithRetry(`${openaiProxiedUrl}/videos/${videoId}`, {
            method: 'GET',
            // headers: Authorization 头由后端代理自动添加
          }, 1);

          if (statusResponse.ok) {
            statusData = await statusResponse.json();
          } else {
            // 格式2: GET /videos/{id} (使用 v1 路径)
            statusResponse = await fetchWithRetry(`${proxiedUrl}/videos/${videoId}`, {
              method: 'GET',
              // headers: Authorization 头由后端代理自动添加
            }, 1);

            if (statusResponse.ok) {
              statusData = await statusResponse.json();
            }
          }

          if (statusData && statusData.id) {
            status = statusData.status;
            progress = statusData.progress || progress;
            onProgress?.(Math.min(progress, 95));
            console.log(`[Video Gateway] Status: ${status}, Progress: ${progress}%`);
            console.log(`[Video Gateway] Response data:`, JSON.stringify(statusData).substring(0, 500));

            if (status === "failed") {
              const errorMsg = statusData.error?.message || "Video generation failed";
              // 终态：抛出后可穿透通用 catch，立即结束轮询
              throw new VideoTaskError('VIDEO_TASK_FAILED', errorMsg, videoId);
            }

            // 检查是否有视频 URL（尝试多种字段名）
            if (status === "completed") {
              console.log(`[Video Gateway] Full completed response:`, JSON.stringify(statusData, null, 2));

              // 尝试从响应中获取视频 URL
              let videoUrl = statusData.url ||
                               statusData.video_url ||
                               statusData.content_url ||
                               statusData.output?.url ||
                               statusData.data?.url ||
                               statusData.result?.url ||
                               statusData.download_url ||
                               statusData.file_url ||
                               statusData.extra?.url ||
                               statusData.extra?.video_url ||
                               statusData.extra?.content_url;

              // 如果响应中有 content 数组，尝试从中获取
              if (!videoUrl && statusData.content && Array.isArray(statusData.content)) {
                const contentItem = statusData.content.find((c: any) => c.type === 'video' || c.url);
                if (contentItem) {
                  videoUrl = contentItem.url || contentItem.video_url;
                }
              }

              // 如果响应中有 videos 数组
              if (!videoUrl && statusData.videos && Array.isArray(statusData.videos) && statusData.videos.length > 0) {
                videoUrl = statusData.videos[0].url || statusData.videos[0];
              }

              // 如果响应中有 generated_videos 数组
              if (!videoUrl && statusData.generated_videos && Array.isArray(statusData.generated_videos) && statusData.generated_videos.length > 0) {
                videoUrl = statusData.generated_videos[0].url || statusData.generated_videos[0].video?.url;
              }

              if (videoUrl) {
                return processVideoUrl(videoUrl, videoId, proxiedUrl);
              } else {
                console.log(`[Video Gateway] Completed but no URL found, trying to download content...`);

                // 尝试调用 download_content API
                // 根据 PH8 文档，使用 client.videos.download_content(video.id)
                // 在浏览器中，我们需要直接调用 API 获取视频内容
                try {
                  // 等待 10 秒让视频内容准备好（根据 PH8 文档建议）
                  console.log(`[Video Gateway] Waiting 10s for video content to be ready...`);
                  await new Promise(resolve => setTimeout(resolve, 10000));

                  // 尝试多种路径格式
                  const contentUrls = [
                    `${proxiedUrl}/videos/${videoId}/content`,
                    `${proxiedUrl}/openai/v1/videos/${videoId}/content`,
                    `${proxiedUrl}/videos/${videoId}/download_content`,
                    `${openaiProxiedUrl}/videos/${videoId}/content`
                  ];

                  for (const contentUrl of contentUrls) {
                    console.log(`[Video Gateway] Trying content URL: ${contentUrl}`);

                    const downloadResponse = await fetchWithRetry(contentUrl, {
                      method: 'GET',
                    }, 0);

                    if (downloadResponse.ok) {
                      const arrayBuffer = await downloadResponse.arrayBuffer();
                      // 从响应头获取 MIME 类型，默认为 video/mp4
                      const contentType = downloadResponse.headers.get('content-type') || 'video/mp4';
                      console.log(`[Video Gateway] Content-Type: ${contentType}, Size: ${arrayBuffer.byteLength} bytes`);

                      // 检查返回数据的类型（通过查看前几个字节）
                      const firstBytes = new Uint8Array(arrayBuffer.slice(0, 20));
                      const hexString = Array.from(firstBytes).map(b => b.toString(16).padStart(2, '0')).join(' ');
                      console.log(`[Video Gateway] First 20 bytes (hex): ${hexString}`);

                      // 检测文件签名
                      const textDecoder = new TextDecoder('utf-8');
                      const firstChars = textDecoder.decode(arrayBuffer.slice(0, 100));
                      console.log(`[Video Gateway] First 100 chars: ${firstChars.substring(0, 100)}`);

                      // 创建指定类型的 Blob
                      const blob = new Blob([arrayBuffer], { type: contentType });
                      const objectUrl = URL.createObjectURL(blob);
                      console.log(`[Video Gateway] Video downloaded as blob: ${objectUrl}, type: ${blob.type}`);
                      return { url: objectUrl, videoRef: videoId };
                    } else {
                      console.log(`[Video Gateway] Content API returned ${downloadResponse.status} for ${contentUrl}`);
                    }
                  }
                } catch (downloadErr) {
                  console.log(`[Video Gateway] Download content failed:`, downloadErr);
                }

                // 继续等待，URL 可能需要时间生成
              }
            }
          } else {
            console.log(`[Video Gateway] Waiting for task... (${retryCount}/${maxRetries})`);
          }
        } catch (e: any) {
          // 终态错误直接向上抛，不再继续重试
          if (e?.name === 'VideoTaskError') throw e;
          console.log(`[Video Gateway] Status check error, retrying... (${retryCount}/${maxRetries})`);
        }
      }

      // 超时后尝试获取最终结果
      const finalResponse = await fetchWithRetry(`${proxiedUrl}/videos/${videoId}`, {
        method: 'GET',
      }, 0).catch(() => null);

      if (finalResponse && finalResponse.ok) {
        const finalData = await finalResponse.json();
        const videoUrl = finalData.url || finalData.video_url || finalData.content_url;
        if (videoUrl) {
          return { url: videoUrl, videoRef: videoId };
        }
      }

      // 轮询超时表示“结果未知”，保留任务 ID，不能判定上游失败
      throw new VideoTaskError(
        'VIDEO_TASK_TIMEOUT',
        `轮询超时，结果暂未确定（任务 ${videoId} 仍可能在上游处理）`,
        videoId
      );

    } catch (err: any) {
      console.error("[Video Gateway Error]", err);
      throw toVideoGenerationError(err);
    }
  }

  // 开发者模式：使用 getAI 查找配置（此时可能没有开启 useThirdPartyGateway）
  const requestedModel = engineId || 'SeeDance-1.0PF';
  const { ai, modelId, node } = getAI(undefined, requestedModel);

  // 如果有有效的第三方节点，使用 PH8 视频 API
  if (node && node.provider !== "Google Cloud") {
    console.log(`[Video Gateway] Using PH8 Video API via getAI for ${node.provider}`);
    try {
      const proxiedUrl = getProxiedUrl(node.url);
      const nodeModelId = node.remoteModelId || remoteModelId;

      console.log(`[Video Gateway] Model: ${nodeModelId}, Endpoint: ${proxiedUrl}/videos`);

      // 构建请求体（比例/时长/分辨率以能力配置为准，不支持时明确报错）
      const requestBody = buildVideoRequestPayload(nodeModelId, prompt, assets, aspectRatio, videoOptions);
      requestBody.client_request_id = clientRequestId;

      // 创建视频任务
      const createResponse = await fetchWithRetry(`${proxiedUrl}/videos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal
      }, 1);

      const responseText = await createResponse.text().catch(() => '');
      let task: any = null;

      try {
        task = JSON.parse(responseText);
      } catch (e) {
        // 解析失败
      }

      if (task && task.id && (task.status === 'queued' || task.status === 'in_progress' || task.status === 'completed')) {
        console.log(`[Video Gateway] Task created successfully:`, task.id);
      } else if (!createResponse.ok) {
        throw new Error(`Gateway Error (${createResponse.status}): ${responseText || createResponse.statusText}`);
      }

      if (!task || !task.id) {
        throw new Error(`Gateway returned invalid response: ${responseText}`);
      }
      const videoId = task.id;

      // 轮询任务状态
      let status = task.status;
      let progress = task.progress || 0;
      let retryCount = 0;
      const maxRetries = 60;

      if (task.url || task.video_url || task.content_url || task.data?.url) {
        const videoUrl = task.url || task.video_url || task.content_url || task.data?.url;
        const trustedDomains = ['wellai.cc', 'doubao.com', 'bytedance.com', 'cdn'];
        const isTrustedUrl = trustedDomains.some(domain => videoUrl.includes(domain));
        const isInvalidUrl = videoUrl.includes('your-domain') || videoUrl.includes('example.com') || !videoUrl.startsWith('http');

        if (isTrustedUrl && !isInvalidUrl) {
          return { url: videoUrl, videoRef: videoId };
        }

        try {
          const contentResponse = await fetchWithRetry(`${proxiedUrl}/videos/${videoId}/content`, {
            method: 'GET',
          }, 0);
          if (contentResponse.ok) {
            const arrayBuffer = await contentResponse.arrayBuffer();
            const contentType = contentResponse.headers.get('content-type') || 'video/mp4';
            const blob = new Blob([arrayBuffer], { type: contentType });
            const objectUrl = URL.createObjectURL(blob);
            return { url: objectUrl, videoRef: videoId };
          }
        } catch (e) {
          console.warn(`[Video Gateway] 后端下载失败: ${(e as Error).message}`);
        }
        return { url: videoUrl, videoRef: videoId };
      }

      while ((status === "in_progress" || status === "queued") && retryCount < maxRetries) {
        if (signal?.aborted) throw new Error("AbortError");

        await new Promise(resolve => setTimeout(resolve, 5000));
        retryCount++;

        try {
          const openaiProxiedUrl = getProxiedUrl('https://wellai.cc', true);
          let statusResponse = await fetchWithRetry(`${openaiProxiedUrl}/videos/${videoId}`, {
            method: 'GET',
          }, 1);

          if (!statusResponse.ok) {
            statusResponse = await fetchWithRetry(`${proxiedUrl}/videos/${videoId}`, {
              method: 'GET',
            }, 1);
          }

          if (statusResponse.ok) {
            const statusData = await statusResponse.json();
            if (statusData && statusData.id) {
              status = statusData.status;
              progress = statusData.progress || progress;
              onProgress?.(Math.min(progress, 95));

              if (status === "failed") {
                throw new VideoTaskError('VIDEO_TASK_FAILED', statusData.error?.message || "Video generation failed", videoId);
              }

              if (status === "completed") {
                const videoUrl = statusData.url || statusData.video_url || statusData.content_url ||
                                statusData.output?.url || statusData.data?.url;
                if (videoUrl) {
                  const trustedDomains = ['wellai.cc', 'doubao.com', 'bytedance.com', 'cdn'];
                  const isTrustedUrl = trustedDomains.some(domain => videoUrl.includes(domain));
                  const isInvalidUrl = videoUrl.includes('your-domain') || videoUrl.includes('example.com') || !videoUrl.startsWith('http');

                  if (isTrustedUrl && !isInvalidUrl) {
                    return { url: videoUrl, videoRef: videoId };
                  }

                  try {
                    const contentResponse = await fetchWithRetry(`${proxiedUrl}/videos/${videoId}/content`, {
                      method: 'GET',
                    }, 0);
                    if (contentResponse.ok) {
                      const arrayBuffer = await contentResponse.arrayBuffer();
                      const contentType = contentResponse.headers.get('content-type') || 'video/mp4';
                      const blob = new Blob([arrayBuffer], { type: contentType });
                      const objectUrl = URL.createObjectURL(blob);
                      return { url: objectUrl, videoRef: videoId };
                    }
                  } catch (e) {
                    console.warn(`[Video Gateway] 后端下载失败: ${(e as Error).message}`);
                  }
                  return { url: videoUrl, videoRef: videoId };
                }
              }
            }
          }
        } catch (e: any) {
          if (e?.name === 'VideoTaskError') throw e;
          console.log(`[Video Gateway] Status check error, retrying...`);
        }
      }

      // 轮询超时表示“结果未知”，保留任务 ID
      throw new VideoTaskError(
        'VIDEO_TASK_TIMEOUT',
        `轮询超时，结果暂未确定（任务 ${videoId} 仍可能在上游处理）`,
        videoId
      );

    } catch (err: any) {
      console.error("[Video Gateway Error]", err);
      throw toVideoGenerationError(err);
    }
  }

  // 兜底：使用 Google SDK（仅在开发者模式下且没有配置第三方节点时）
  console.log(`[Video Gateway] Falling back to Google SDK`);
  const config: any = {
    numberOfVideos: 1,
    aspectRatio: (aspectRatio === '16:9' || aspectRatio === '9:16') ? aspectRatio : '16:9',
    resolution: '720p'
  };

  let operation;
  if (assets.length > 0) {
    operation = await ai.models.generateVideos({
      model: modelId!,
      prompt,
      image: {
        imageBytes: assets[0].split(',')[1],
        mimeType: 'image/jpeg'
      },
      config
    });
  } else {
    operation = await ai.models.generateVideos({
      model: modelId!,
      prompt,
      config
    });
  }

  while (!operation.done) {
    if (signal?.aborted) throw new Error("AbortError");
    await new Promise(resolve => setTimeout(resolve, 10000));
    operation = await ai.operations.getVideosOperation({ operation: operation });
  }

  const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
  const finalUrl = downloadLink || '';

  return {
    url: finalUrl,
    videoRef: operation.response?.generatedVideos?.[0]?.video
  };
}
