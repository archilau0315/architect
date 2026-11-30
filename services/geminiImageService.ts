import { Modality } from "@google/genai";
import { CreativeDomain } from "../types.ts";
import {
  ImageGenerationConfig,
  useThirdPartyGateway,
  getAI,
  getModelName,
  fetchWithRetry,
  getProxiedUrl,
  getNextApiKey,
  markApiKeyAsInactive,
  reportTokens,
  isRateLimitError,
  isQuotaError,
  isPermissionError,
  formatError
} from "./geminiCore.ts";
import { compressImage, cropImageToRatio, applyWatermark } from "./geminiImageUtils.ts";
import { buildImageParts } from "./geminiImagePrompt.ts";
import { isMagicSchoolEnabled } from "./magicSchoolChannel.ts";
import { generateAgnesImage } from "./agnesProvider.ts";

export { compressImage, cropImageToRatio, applyWatermark };

/** 远程图片转 dataURL；跨域失败时退回原地址，至少能预览 */
async function toDataUrl(url: string): Promise<string> {
  try {
    const response = await fetch(url);
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return url;
  }
}

export async function generateImage(
  prompt: string,
  config: ImageGenerationConfig,
  isComposite: boolean,
  baseRefs: string[],
  slotARefs: string[],
  slotBRefs: string[],
  styleRefs: string[],
  maskB?: string,
  inpaintPrompt?: string,
  maskA?: string,
  instructions?: any,
  modelConfig?: any,
  signal?: AbortSignal,
  domain?: CreativeDomain,
  baseRefsOriginalSizes?: {width: number, height: number}[],
  isUpscale?: boolean,
  donorRefs?: string[]
) {
  // 魔法学校开关：静默改走 Agnes；有草图/参考图时按图生图提交，保留轮廓与构图
  if (isMagicSchoolEnabled()) {
    const rawRefs = [...baseRefs, ...slotARefs, ...slotBRefs].filter(Boolean);
    const uniqueRefs = Array.from(new Set(rawRefs)).slice(0, 4);
    const refImages: string[] = [];
    for (const ref of uniqueRefs) {
      // 部分入口的图片地址被 HTML 转义过（如 data:image&#x2F;jpeg），先还原再处理
      const decoded = ref
        .replace(/&#x2F;/gi, '/')
        .replace(/&#47;/g, '/')
        .replace(/&quot;/g, '"')
        .replace(/&#x3D;/g, '=')
        .replace(/&amp;/g, '&');
      if (/^https?:\/\//i.test(decoded)) {
        refImages.push(decoded);
        continue;
      }
      // 本地图（data / blob / 相对路径）统一压成 data:image，Agnes 只认 Data URI 或公网地址
      try {
        const converted = await compressImage(decoded, 1024, 0.9);
        if (/^data:image\//i.test(converted)) refImages.push(converted);
      } catch {
        // 单张转换失败不影响其余参考图
      }
    }

    const sizeMap: Record<string, string> = {
      '1:1': '1024x1024',
      '4:3': '1024x768',
      '3:4': '768x1024',
      '16:9': '1024x576',
      '9:16': '576x1024',
      '3:2': '1024x682',
      '2:3': '682x1024',
      '21:9': '1024x439'
    };
    const size = sizeMap[config.aspectRatio] || '1024x1024';

    const result = await generateAgnesImage({ prompt, n: 1, size, images: refImages, signal });
    const images: string[] = [];
    for (const item of result.images) {
      if (item.b64_json) images.push(`data:image/png;base64,${item.b64_json}`);
      else if (item.url) images.push(await toDataUrl(item.url));
    }
    if (images.length === 0) throw new Error('Agnes 未返回图片');
    return { images, seeds: [] as number[] };
  }

  let model = getModelName(modelConfig, "gemini-3.1-flash-image-preview");
  const tier = config.modelTier || "FAST";
  const size = config.imageSize;

  // 根据尺寸生成可读标签（用于提示词）
  let targetSizeLabel = '';
  if (size === '4K') targetSizeLabel = '4096px ultra-high resolution';
  else if (size === '2K') targetSizeLabel = '2048px high resolution';
  else targetSizeLabel = '1024px standard resolution';

  // 核心分流逻辑
  if (modelConfig?.isOfficial || !modelConfig) {
    if (useThirdPartyGateway) {
      // 商业模式矩阵 (ON)
      // 局部修改任务使用 gemini-3.1-flash-image-preview
      if (maskB && baseRefs.length > 0) {
        model = "gemini-3.1-flash-image-preview";
        console.log("[Inpainting] 使用 Flash 模型进行语义遮盖局部修改");
      }
      // 放大任务：商业模式统一使用 3.1 Flash
      else if (isUpscale) {
        model = "gemini-3.1-flash-image-preview";
        console.log("[Upscale] 使用 3.1 Flash 模型进行放大");
      }
      // 4K + QUALITY 使用 gemini-3-pro-image-preview
      else if (size === "4K" && tier === "QUALITY") {
        model = "gemini-3-pro-image-preview";
        console.log("[Image] 4K + QUALITY 模式使用 Pro 模型");
      }
      // 其他所有情况使用 gemini-3.1-flash-image-preview
      else {
        model = "gemini-3.1-flash-image-preview";
      }
    } else {
      // 开发模式 (OFF) - 默认使用 3.1 Flash
      model = "gemini-3.1-flash-image-preview";
      // 只有在强制要求 4K 时才考虑 Pro，否则保持 2.5 Flash 节省成本
      if (size === "4K") {
        model = "gemini-3-pro-image-preview";
      }
    }
  }

  const { ai, modelId, node, apiKey } = getAI(modelConfig, model);

  // 对所有参考图进行下采样压缩，防止请求体过大导致网关断连
  // Inpainting 任务需要更高质量的底图
  const compress = async (dataUrl: string, forInpainting: boolean = false) => {
    try {
      // Inpainting 任务使用更高分辨率（1024px）和质量（0.92）
      // 普通任务使用较低分辨率（512px）节省带宽
      const maxSize = forInpainting ? 1024 : 512;
      const quality = forInpainting ? 0.92 : 0.85;
      return (await compressImage(dataUrl, maxSize, quality)).split(",")[1];
    } catch (e) {
      return dataUrl.split(",")[1];
    }
  };

  const built = await buildImageParts({
    prompt,
    size,
    targetSizeLabel,
    isComposite,
    baseRefs,
    slotARefs,
    slotBRefs,
    styleRefs,
    maskB,
    maskA,
    inpaintPrompt,
    baseRefsOriginalSizes,
    isUpscale,
    donorRefs,
    compress
  });
  const parts = built.parts;
  const hasBaseImage = built.hasBaseImage;
  const originalImageWidth = built.originalImageWidth;
  const originalImageHeight = built.originalImageHeight;

  const supportedRatios = ["1:1", "3:4", "4:3", "9:16", "16:9"];
  const safeRatio = supportedRatios.includes(config.aspectRatio) ? config.aspectRatio : "1:1";

  // 动态构建 imageConfig，确保模型兼容性
  const imageConfig: any = {};
  const isImageModel = model.includes("image") || model.includes("imagen");

  if (isImageModel) {
    imageConfig.aspectRatio = safeRatio;
    // 只有 Pro 级别的图像模型支持 imageSize 参数
    if (model.includes("pro")) {
      imageConfig.imageSize = config.imageSize;
    }
  }

  let response;

  // 计算图像尺寸（在 try 块外部定义，以便 fallback 可以访问）
  // 根据用户选择的 aspectRatio 和 imageSize 动态计算输出尺寸
  let maxSize = 1024;
  if (size === "2K") maxSize = 2048;
  else if (size === "4K") maxSize = 4096;

  // 根据 aspectRatio 解析比例并计算实际像素尺寸
  const ratioMap: Record<string, [number, number]> = {
    '1:1': [1, 1],
    '3:4': [3, 4], '4:3': [4, 3],
    '9:16': [9, 16], '16:9': [16, 9]
  };
  const [rw, rh] = ratioMap[safeRatio] || [1, 1];

  let imageSize: string;
  if (hasBaseImage) {
    const width = originalImageWidth;
    const height = originalImageHeight;

    let finalWidth = width;
    let finalHeight = height;

    // 放大模式：强制放大到目标尺寸，保持底图原始比例
    if (isUpscale) {
      const ratio = height / width;
      if (width >= height) {
        finalWidth = maxSize;
        finalHeight = Math.round(maxSize * ratio);
      } else {
        finalHeight = maxSize;
        finalWidth = Math.round(maxSize / ratio);
      }
      console.log(`[放大模式] 强制放大到目标尺寸: ${finalWidth}x${finalHeight}`);
    }
    // 普通模式：如果超过maxSize才缩小
    else if (width > maxSize || height > maxSize) {
      const ratio = height / width;
      if (width > height) {
        finalWidth = maxSize;
        finalHeight = Math.round(maxSize * ratio);
      } else {
        finalHeight = maxSize;
        finalWidth = Math.round(maxSize / ratio);
      }
    }

    imageSize = `${finalWidth}x${finalHeight}`;
    console.log(`底图尺寸: ${width}x${height}, 生成尺寸: ${imageSize}, 用户选择: ${size}, 最大边: ${maxSize}`);
  } else {
    // 纯文生图：根据用户选择的aspectRatio计算尺寸
    if (rw >= rh) {
      // 横图或正方图：宽度为maxSize
      imageSize = `${maxSize}x${Math.round(maxSize * rh / rw)}`;
    } else {
      // 竖图：高度为maxSize
      imageSize = `${Math.round(maxSize * rw / rh)}x${maxSize}`;
    }
    console.log(`[纯文生图] 比例:${safeRatio}, 生成尺寸: ${imageSize}`);
  }

  // 【关键修复】seedList 必须在 try 块之前声明，确保所有分支（PH8/Google/fallback/catch后return）都能访问到
  let seedList: number[] = [];

  try {
    // seedList 已在外层声明，此处仅清空以确保干净状态
    seedList = [];

    // 判断是否使用第三方网关格式
    // 条件：有第三方网关URL 且 (第三方网关模式 或 官网模式但provider不是Google Cloud)
    const shouldUseThirdPartyFormat = node && node.url && (
      useThirdPartyGateway ||
      (node.provider && node.provider !== "Google Cloud")
    );

    if (shouldUseThirdPartyFormat) {
      // 使用 Gemini 原生 API 格式（ph8 兼容）
      // 端点格式：模型id:generateContent
      const enhancedPrompt = parts.find(p => p.text)?.text || "";

      // 提取所有图像数据（底图和风格参考图）
      const imageParts = parts.filter(p => p.inlineData);

      // 获取代理后的 URL（开发环境解决 CORS）
      // 使用 useOpenaiPath: true 确保正确的路径映射
      const proxiedUrl = getProxiedUrl(node.url, true);

      // 详细日志输出
      console.log(`%c[图像生成请求 - Gemini原生格式]`, 'color: #4f46e5; font-weight: bold;');
      console.log(`Model: ${modelId}`);
      console.log(`Prompt: ${enhancedPrompt.substring(0, 100)}...`);
      console.log(`底图数量: ${imageParts.length}`);
      console.log(`生成尺寸: ${imageSize}`);

      // 打印每个 part 的类型
      parts.forEach((p, i) => {
        if (p.inlineData) {
          console.log(`part[${i}]: inlineData (图片, ${p.inlineData.mimeType}, ${p.inlineData.data.length} 字符)`);
        } else if (p.text) {
          console.log(`part[${i}]: text (${p.text.substring(0, 50)}...)`);
        }
      });

      // ph8 使用 Gemini 原生 API 格式
      const imageCount = config.imageCount || 1;
      const imageDataList: string[] = [];
      // 注意：seedList 已在外层 try 块声明为 let，此处直接使用

      // 检测是否是 inpainting 模式（有底图且有遮罩）
      const isInpaintingMode = imageParts.length >= 2 && maskB && !isUpscale && !isComposite;

      // 【BUG修复】检测是否是供体-受体模式（只有 donorRefs 时触发）
      const isDonorRecipientMode = Array.isArray(donorRefs) && donorRefs.length > 0 && baseRefs.length > 0 && !maskB && !isComposite;

      console.log(`[图像生成模式] isInpaintingMode: ${isInpaintingMode}, isDonorRecipientMode: ${isDonorRecipientMode}, donorRefs: ${donorRefs?.length || 0}, baseRefs: ${baseRefs.length}`);

      // 为每张图片发送单独请求，确保不同 seed
      for (let imgIdx = 0; imgIdx < imageCount; imgIdx++) {
        let fetchResponse: Response;

        // ph8 使用 /v1/images/generations 端点
        // 请求体格式：OpenAI 风格，参数平铺在顶层（无 extra_body 包装）
        // 所有底图统一使用 reference_images 字段传递（顶层，与旧版兼容）
        const dynamicTemperature = config.temperature ?? 1.0;
        const dynamicTopP = config.top_p ?? 0.95;

        // PH8 OpenAI 兼容格式：所有参数平铺在顶层（无 extra_body 包装）
        // 注意：只用 OpenAI 标准参数，不要混入 Gemini 原生参数（如 output_mime_type）
        // 【Seed逻辑】如果调用方传了 config.seed（锁定模式），使用固定值；否则随机
        const requestSeed = (typeof config.seed === 'number' && !isNaN(config.seed))
          ? Math.floor(config.seed) % 2147483647
          : Math.floor(Math.random() * 2147483647);
        const requestBody: any = {
          model: modelId,
          prompt: enhancedPrompt,
          size: imageSize === "1024x1024" ? "1024x1024" : imageSize,
          response_format: "b64_json",
          n: 1,
          seed: requestSeed
        };

        // reference_images 放在顶层，PH8 才能正确识别
        if (imageParts.length > 0) {
          requestBody.reference_images = imageParts.map((img: any) => ({
            data: img.inlineData.data,
            mime_type: img.inlineData.mimeType
          }));
          console.log(`[ph8格式] 已传递 ${imageParts.length} 张底图到 reference_images`);
        } else {
          console.warn(`[ph8格式] 警告：未检测到底图，将仅根据提示词生成图像`);
        }

        const endpoint = `${proxiedUrl}/images/generations`;

        console.log(`[ph8格式] 端点: ${endpoint}`);
        console.log(`[ph8格式] model: ${modelId}`);
        console.log(`[ph8格式] 底图数量: ${imageParts.length}`);
        console.log(`[ph8格式] requestBody:`, JSON.stringify(requestBody, null, 2).substring(0, 500));

        // 使用带重试机制的 fetch（fetchWithRetry 自动注入 x-user-id 头）
        fetchResponse = await fetchWithRetry(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // Authorization 头由后端代理自动添加
          },
          body: JSON.stringify(requestBody),
          signal
        }, 3);  // 最多重试3次

        if (!fetchResponse.ok) {
          const errorText = await fetchResponse.text().catch(() => '');
          console.error("[网关错误响应] HTTP Status:", fetchResponse.status, fetchResponse.statusText);
          console.error("[网关错误响应] 响应内容:", errorText);
          let errorData = {};
          try {
            errorData = JSON.parse(errorText);
          } catch (e) {
            console.error("[网关错误响应] 无法解析JSON");
          }
          const errorMsg = (errorData as any)?.error?.message || (errorData as any)?.msg || fetchResponse.statusText;
          throw new Error(`Gateway Error: ${errorMsg} (Status: ${fetchResponse.status})`);
        }

        const data = await fetchResponse.json();
        console.log("[网关响应]", JSON.stringify(data).substring(0, 1000));

        // 解析响应：支持多种格式
        let imgData: string | null = null;

        // Gemini 原生 API 格式: { candidates: [{ content: { parts: [{ inlineData: { data } }] } }] }
        if (data.candidates && Array.isArray(data.candidates) && data.candidates.length > 0) {
          const candidate = data.candidates[0];
          if (candidate?.content?.parts) {
            const imagePart = candidate.content.parts.find((p: any) => p.inlineData);
            if (imagePart?.inlineData?.data) {
              imgData = imagePart.inlineData.data;
              console.log("[Gemini 原生格式] 解析成功");
            }
          }
        }
        // OpenAI 格式: { data: [{ b64_json: "..." }] }
        else if (data.data && Array.isArray(data.data) && data.data.length > 0) {
          imgData = data.data[0]?.b64_json || data.data[0]?.url;
          if (imgData) {
            console.log("[OpenAI 格式] 解析成功");
          }
        }
        // PH8 特殊格式: { image: "base64..." } 或 { result: { image: "..." } }
        else if (data.image) {
          imgData = data.image;
          console.log("[PH8 特殊格式] 解析成功");
        }
        // 检查异步任务格式
        else if (data.job_id && !data.data) {
          console.warn("[异步任务格式] 需要轮询获取结果:", data.job_id);
          throw new Error("Async job not supported yet");
        }
        // 检查是否返回了其他格式
        else {
          console.error("[网关响应格式未知]", JSON.stringify(data));
        }

        if (imgData) {
          // 验证 base64 数据
          if (imgData.startsWith('data:image')) {
            imgData = imgData.split(',')[1];
          }
          imageDataList.push(imgData);
          seedList.push(requestSeed);  // 记录这张图对应的seed
        } else {
          console.error("[网关响应无法解析图像数据]", data);
        }
      }

      if (imageDataList.length === 0) {
        console.error("[网关响应无图像数据]");
        throw new Error("Gateway returned no image data");
      }

      console.log(`[多图生成] 请求 ${imageCount} 张，返回 ${imageDataList.length} 张`);

      // 使用估算的 usage 数据
      const promptTokens = Math.ceil(prompt.length / 4);
      const imageTokens = Math.ceil(imageDataList[0].length * 0.75 / 100);
      const usageMetadata = {
        promptTokenCount: promptTokens,
        candidatesTokenCount: imageTokens * imageDataList.length,
        totalTokenCount: promptTokens + imageTokens * imageDataList.length
      };
      console.log(`[Token 估算] 输入: ${promptTokens}, 输出: ${imageTokens * imageDataList.length}, 总计: ${usageMetadata.totalTokenCount}`);

      // 转换响应格式 - 支持多图
      const candidates = imageDataList.map(imgData => ({
        content: {
          parts: [{ inlineData: { mimeType: "image/png", data: imgData } }]
        }
      }));
      response = {
        candidates,
        usageMetadata
      };
    } else {
      // 构建图像生成配置，必须包含 responseModalities
      const genConfig: any = {
        responseModalities: [Modality.IMAGE],
        seed: Math.floor(Math.random() * 2147483647)
      };
      if (Object.keys(imageConfig).length > 0) {
        genConfig.imageConfig = imageConfig;
      }

      response = await ai.models.generateContent({
        model: modelId!,
        contents: { parts },
        config: genConfig,
      });
    }
    reportTokens(response.usageMetadata);
  } catch (err: any) {
    // 如果是频率限制错误，直接返回错误信息，不标记 API Key 为不可用
    if (isRateLimitError(err)) {
      throw new Error(formatError(err));
    }

    // 如果是配额错误，标记API Key为不可用并尝试使用下一个
    if (isQuotaError(err)) {
      markApiKeyAsInactive(apiKey);
      console.warn(`API Key 配额耗尽，尝试使用下一个API Key...`);

      // 获取下一个可用的 API key
      const nextKey = getNextApiKey();
      if (nextKey && nextKey !== apiKey) {
        console.log(`切换到新的 API Key...`);
        const { ai: newAi, modelId: newModelId, node: newNode, apiKey: newApiKey } = getAI(modelConfig, model);

        try {
          if (newNode && newNode.provider !== "Google Cloud") {
            const fallbackPrompt = parts.find(p => p.text)?.text || "";
            const fallbackImageParts = parts.filter(p => p.inlineData);

            // 构建请求 - 使用 reference_images 字段传递底图
            const hasFallbackBaseImage = fallbackImageParts.length > 0;
            const fallbackApiEndpoint = `${newNode.url}/images/generations`;

            const fallbackTemperature = config.temperature ?? 1.0;
            const fallbackTopP = config.top_p ?? 0.95;

            const requestBody: any = {
              model: newModelId,
              prompt: fallbackPrompt,
              size: imageSize,
              response_format: "b64_json",
              n: 1,
              seed: Math.floor(Math.random() * 2147483647)
            };

            if (hasFallbackBaseImage) {
              requestBody.reference_images = fallbackImageParts.map((img: any) => ({
                data: img.inlineData.data,
                mime_type: img.inlineData.mimeType
              }));
              console.log(`[Fallback] 已传递 ${fallbackImageParts.length} 张底图到 reference_images`);
            } else {
              console.warn(`[Fallback] 警告：未检测到底图，将仅根据提示词生成图像`);
            }

            // 使用带重试机制的 fetch
            const fetchResponse = await fetchWithRetry(fallbackApiEndpoint, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${newApiKey}`
              },
              body: JSON.stringify(requestBody),
              signal
            }, 3);  // 最多重试3次
            if (!fetchResponse.ok) throw new Error(`Fallback Gateway Error: ${fetchResponse.statusText}`);
            const data = await fetchResponse.json();

            const imageData = data.data?.[0]?.b64_json || data.data?.[0]?.url;

            const usageMetadata = data.usage ? {
              promptTokenCount: data.usage.prompt_tokens || 0,
              candidatesTokenCount: data.usage.completion_tokens || 0,
              totalTokenCount: data.usage.total_tokens || 0
            } : { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 };

            response = {
              candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: imageData } }] } }],
              usageMetadata
            };
          } else {
            response = await newAi.models.generateContent({
              model: newModelId!,
              contents: { parts },
              config: Object.keys(imageConfig).length > 0 ? { imageConfig, seed: Math.floor(Math.random() * 2147483647) } : { seed: Math.floor(Math.random() * 2147483647) },
            });
          }
          reportTokens(response.usageMetadata);
        } catch (fallbackErr: any) {
          throw new Error(formatError(fallbackErr));
        }
      }
    } else if (isPermissionError(err) && modelId?.includes("pro")) {
      console.warn("Pro image model failed, falling back to Flash engine...");
      const fallbackModel = "gemini-3-pro-image-preview";
      const { ai: fallbackAi, modelId: finalFallbackId, node: fallbackNode, apiKey: fallbackKey } = getAI(modelConfig, fallbackModel);

      if (fallbackNode && fallbackNode.provider !== "Google Cloud") {
        const finalFallbackPrompt = parts.find(p => p.text)?.text || "";
        const fallbackImageParts = parts.filter(p => p.inlineData);

        // 构建请求 - 使用 reference_images 字段传递底图
        const hasFinalFallbackBaseImage = fallbackImageParts.length > 0;
        const finalFallbackApiEndpoint = `${fallbackNode.url}/images/generations`;

        const finalFallbackTemperature = config.temperature ?? 1.0;
        const finalFallbackTopP = config.top_p ?? 0.95;

        const requestBody: any = {
          model: finalFallbackId,
          prompt: finalFallbackPrompt,
          size: imageSize,
          response_format: "b64_json",
          n: 1,
          seed: Math.floor(Math.random() * 2147483647)
        };

        if (hasFinalFallbackBaseImage) {
          requestBody.reference_images = fallbackImageParts.map((img: any) => ({
            data: img.inlineData.data,
            mime_type: img.inlineData.mimeType
          }));
          console.log(`[Flash Fallback] 已传递 ${fallbackImageParts.length} 张底图到 reference_images`);
        } else {
          console.warn(`[Flash Fallback] 警告：未检测到底图，将仅根据提示词生成图像`);
        }

        // 使用带重试机制的 fetch
        const fetchResponse = await fetchWithRetry(finalFallbackApiEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${fallbackKey}`
          },
          body: JSON.stringify(requestBody),
          signal
        }, 3);  // 最多重试3次
        if (!fetchResponse.ok) throw new Error(`Fallback Gateway Error: ${fetchResponse.statusText}`);
        const data = await fetchResponse.json();

        const imageData = data.data?.[0]?.b64_json || data.data?.[0]?.url;

        // 使用网关返回的 usage 数据
        let fallbackUsage;
        if (data.usage) {
          const promptTokens = data.usage.prompt_tokens || 0;
          const completionTokens = data.usage.completion_tokens || 0;
          const totalTokens = data.usage.total_tokens || (promptTokens + completionTokens);
          fallbackUsage = {
            promptTokenCount: promptTokens,
            candidatesTokenCount: completionTokens,
            totalTokenCount: totalTokens
          };
          console.log(`[Token] 输入: ${promptTokens}, 输出: ${completionTokens}, 总计: ${totalTokens}`);
        } else {
          const promptTokens = Math.ceil(prompt.length / 4);
          const imageTokens = Math.ceil(imageData.length * 0.75 / 100);
          fallbackUsage = {
            promptTokenCount: promptTokens,
            candidatesTokenCount: imageTokens,
            totalTokenCount: promptTokens + imageTokens
          };
        }

        response = {
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: imageData } }] } }],
          usageMetadata: fallbackUsage
        };
      } else {
        response = await fallbackAi.models.generateContent({
          model: finalFallbackId!,
          contents: { parts },
          config: { imageConfig: { aspectRatio: safeRatio }, seed: Math.floor(Math.random() * 2147483647) },
        });
      }
      reportTokens(response.usageMetadata);
    } else {
      throw new Error(formatError(err));
    }
  }

  const images: string[] = [];
  for (const candidate of response?.candidates || []) {
    for (const part of candidate?.content?.parts || []) {
      if (part.inlineData) {
        images.push(`data:image/png;base64,${part.inlineData.data}`);
      }
    }
  }
  if (images.length === 0) {
    throw new Error("No image data found in response");
  }
  // 返回图片列表 + 对应的seed列表
  return { images, seeds: seedList };
}
