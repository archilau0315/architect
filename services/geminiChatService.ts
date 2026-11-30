import { ThinkingLevel } from "@google/genai";
import { CreativeDomain } from "../types.ts";
import {
  DEFAULT_SYSTEM_PRESETS,
  useThirdPartyGateway,
  getAI,
  getModelName,
  fetchWithRetry,
  getProxiedUrl,
  reportTokens,
  parseJsonSafely,
  formatError,
  isPermissionError
} from "./geminiCore.ts";
import { compressImage } from "./geminiImageUtils.ts";

export async function analyzeImageWithKeywords(images: Array<{data: string, type: string}>, prompt: string, instructions?: any, modelConfig?: any, signal?: AbortSignal): Promise<{analysis: string, keywords: string[]}> {
  const defaultModel = useThirdPartyGateway ? "gemini-3.1-flash" : "gemini-1.5-flash";
  const requestedModel = getModelName(modelConfig, defaultModel);
  const { ai, modelId, node } = getAI(modelConfig, requestedModel);

  const systemInstruction = instructions?.VISUAL_ANALYST || DEFAULT_SYSTEM_PRESETS.VISUAL_ANALYST;
  const analysisPrompt = `请分析以下图像，并提取最相关的关键词。

用户问题：${prompt}

分析要求：
1. 详细分析图像内容，包括构图、材质、光影、领域特征等
2. 提取5-10个最能代表图像内容的关键词
3. 输出格式：先输出详细分析，然后在最后以 "关键词：[" 开头，"]" 结尾的格式列出关键词`;

  const parts: any[] = [];
  parts.push({ text: analysisPrompt });

  // 处理图像数据
  for (const img of images) {
    try {
      const compressedImage = await compressImage(img.data, 1024, 0.85);
      const imageData = compressedImage.split(",")[1];
      parts.push({ inlineData: { mimeType: img.type || "image/jpeg", data: imageData } });
    } catch (e) {
      console.error("图像压缩失败:", e);
    }
  }

  try {
    const genConfig: any = {
      systemInstruction: systemInstruction,
      maxOutputTokens: 2048,
    };
    if (modelId?.includes("gemini-3")) {
      genConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }

    const response = await ai.models.generateContent({
      model: modelId!,
      contents: parts,
      config: genConfig,
    });

    reportTokens(response.usageMetadata);
    const text = response.text || '';

    // 提取关键词
    const keywordMatch = text.match(/关键词：\[(.*?)\]/);
    let keywords: string[] = [];
    if (keywordMatch && keywordMatch[1]) {
      keywords = keywordMatch[1].split(',').map(k => k.trim()).filter(k => k);
    }

    // 移除关键词部分，保留纯分析内容
    const analysis = text.replace(/关键词：\[.*?\]/, '').trim();

    return { analysis, keywords };
  } catch (err: any) {
    console.error("图像分析失败:", err);
    throw new Error(formatError(err));
  }
}

export async function enhancePrompt(idea: string, domain: CreativeDomain, instructions: any, modelConfig: any, signal?: AbortSignal): Promise<{ zh: string; en: string; analysis: string }> {
  const defaultModel = useThirdPartyGateway ? "deepseek-v3.2" : "gemini-1.5-flash";
  const requestedModel = getModelName(modelConfig, defaultModel);
  const { ai, modelId, node, apiKey } = getAI(modelConfig, requestedModel);

  const systemInstruction = instructions.PROMPT_SPECIALIST;
  const userPrompt = `[Creative Domain]: ${domain}\n[User Idea]: ${idea}`;

  // 如果是非官方节点且不是 Google Cloud，尝试使用 OpenAI 协议
  if (node && node.provider !== "Google Cloud") {
    try {
      const proxiedUrl = getProxiedUrl(node.url);
      const response = await fetchWithRetry(`${proxiedUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
          // Authorization 头由后端代理自动添加，x-user-id 由 fetchWithRetry 自动注入
        },
        body: JSON.stringify({
          model: modelId,
          messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: userPrompt }
          ],
          response_format: { type: "json_object" },
          max_tokens: 512,
          stop: ["}"]
        }),
        signal
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const errorMsg = errorData.error?.message || response.statusText;
        throw new Error(`Gateway Error: ${errorMsg} (Status: ${response.status})`);
      }
      const data = await response.json();
      const text = data.choices[0].message.content;
      return parseJsonSafely(text || '{}');
    } catch (err: any) {
      console.error("Gateway Text Error:", err);
      throw new Error(`[商业模式故障] 提示词增强异常: ${err.message}`);
    }
  }

  try {
    const genConfig: any = {
      systemInstruction: systemInstruction,
      maxOutputTokens: 1024,
    };
    if (modelId?.includes("gemini-3")) {
      genConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
    const response = await ai.models.generateContent({
      model: modelId!,
      contents: userPrompt,
      config: genConfig,
    });
    reportTokens(response.usageMetadata);
    return parseJsonSafely(response.text || '{}');
  } catch (err: any) {
    if (isPermissionError(err) && modelId?.includes("pro")) {
      console.warn("Pro model failed, falling back to Flash for enhancement...");
      const fallbackResponse = await ai.models.generateContent({
        model: "gemini-1.5-flash",
        contents: userPrompt,
        config: {
          systemInstruction: systemInstruction,
          maxOutputTokens: 512
        },
      });
      reportTokens(fallbackResponse.usageMetadata);
      return parseJsonSafely(fallbackResponse.text || '{}');
    }
    throw new Error(formatError(err));
  }
}

export async function analyzeImage(image: string, prompt: string, instructions: any, modelConfig: any, signal?: AbortSignal) {
  const defaultModel = useThirdPartyGateway ? "gemini-3.1-flash-lite" : "gemini-3-flash-preview";
  const requestedModel = getModelName(modelConfig, defaultModel);
  const { ai, modelId, node, apiKey } = getAI(modelConfig, requestedModel);

  // Suggestion 5: Visual Downsampling to 512px for analysis tasks
  const compressedImage = await compressImage(image, 512);
  const base64Data = compressedImage.split(",")[1];

  const genConfig: any = {
    systemInstruction: instructions.VISUAL_ANALYST,
    maxOutputTokens: 2048
  };
  if (modelId?.includes("gemini-3")) {
    genConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }

  if (node && node.provider !== "Google Cloud") {
    try {
      const proxiedUrl = getProxiedUrl(node.url, true);
      // 直接使用 base64 数据传递图片
      const imageUrl = `data:image/jpeg;base64,${base64Data}`;
      const fetchResponse = await fetchWithRetry(`${proxiedUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelId,
          messages: [
            { role: "system", content: instructions.VISUAL_ANALYST },
            { role: "user", content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: imageUrl } }
            ]}
          ],
          max_tokens: 2048
        }),
        signal
      }, 3);

      if (!fetchResponse.ok) {
        const errorData = await fetchResponse.json().catch(() => ({}));
        throw new Error(`Gateway Error: ${errorData.error?.message || fetchResponse.statusText}`);
      }
      const data = await fetchResponse.json();
      return data.choices[0].message.content;
    } catch (err: any) {
      console.error("Gateway Analysis Error:", err);
      throw new Error(`[商业模式故障] 视觉分析异常: ${err.message}`);
    }
  }

  const response = await ai.models.generateContent({
    model: modelId!,
    contents: {
      parts: [
        { inlineData: { mimeType: "image/jpeg", data: base64Data } },
        { text: prompt },
      ],
    },
    config: genConfig,
  });
  reportTokens(response.usageMetadata);
  return response.text;
}

export async function generateReversePrompt(image: string, instructions: any, modelConfig: any, signal?: AbortSignal): Promise<{ zh: string; en: string; analysis: string }> {
  const defaultModel = useThirdPartyGateway ? "gemini-3-flash-preview" : "gemini-3-pro-preview";
  const requestedModel = getModelName(modelConfig, defaultModel);
  const { ai, modelId, node, apiKey } = getAI(modelConfig, requestedModel);

  // 【反推提示词】网关路径用 512px 图片（后端已跳过 sanitize，base64 不再被破坏）
  // 原生 API 路径同样 512px（inlineData 方式）
  const compressedImageForGateway = await compressImage(image, 512);
  const base64ForGateway = compressedImageForGateway.split(",")[1];
  const compressedImage = await compressImage(image, 512);
  const base64Data = compressedImage.split(",")[1];

  // 【反推提示词】优先使用 Google 原生 API（inlineData 方式传递图片）
  // 第三方网关 /chat/completions 端点可能因 base64 过长触发"非法字符"拦截
  const useNativePath = !node || node.provider === "Google Cloud";

  if (!useNativePath) {
    try {
      const proxiedUrl = getProxiedUrl(node.url, true);
      const imageUrl = `data:image/jpeg;base64,${base64ForGateway}`;
      console.log(`[反推] 网关请求 base64 长度: ${base64ForGateway.length} (${(base64ForGateway.length/1024).toFixed(1)}KB)`);
      const fetchResponse = await fetchWithRetry(`${proxiedUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'Cache-Control': 'no-cache, no-store, must-revalidate'
        },
        body: JSON.stringify({
          model: modelId,
          messages: [
            { role: "user", content: [
              { type: "text", text: "Please analyze the image I provided and deconstruct its visual elements. Output a JSON with fields: zh (Chinese description), en (English prompt), analysis (style analysis)." },
              { type: "image_url", image_url: { url: imageUrl } }
            ]}
          ],
          max_tokens: 1024
        }),
        signal,
        cache: 'no-store'
      });

      if (!fetchResponse.ok) {
        const errorText = await fetchResponse.text().catch(() => '');
        console.error("[反推] 网关错误:", fetchResponse.status, errorText.substring(0, 200));
        throw new Error(`Gateway ${fetchResponse.status}: ${errorText.substring(0, 100)}`);
      }
      const data = await fetchResponse.json();
      return parseJsonSafely(data.choices[0].message.content || '{}');
    } catch (err: any) {
      console.warn("[反推] 网关路径失败，降级到 Google 原生 API:", err.message);
      // 不抛出异常，继续走下方的 Google 原生路径
    }
  }

  const request: any = {
    model: modelId!,
    contents: {
      parts: [
        { inlineData: { mimeType: "image/jpeg", data: base64Data } },
        { text: "Deconstruct the visual elements and provide a prompt to replicate this style." },
      ],
    },
    config: {
      systemInstruction: instructions.PROMPT_SPECIALIST,
      maxOutputTokens: 1024,
    },
  };

  if (modelId?.includes("gemini-3")) {
    request.config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }

  try {
    const response = await ai.models.generateContent(request);
    reportTokens(response.usageMetadata);
    return parseJsonSafely(response.text || '{}');
  } catch (err: any) {
    if (isPermissionError(err) && modelId?.includes("pro")) {
      console.warn("Pro model failed, falling back to Flash for reverse prompt...");
      const fallbackResponse = await ai.models.generateContent({
        ...request,
        model: "gemini-3-flash-preview"
      });
      reportTokens(fallbackResponse.usageMetadata);
      return parseJsonSafely(fallbackResponse.text || '{}');
    }
    throw new Error(formatError(err));
  }
}

export async function chat(prompt: string, history: any[], mode: string, files: any[], instructions: any, modelConfig: any, signal?: AbortSignal) {
  // 模型选择逻辑
  let defaultModel: string;

  if (useThirdPartyGateway) {
    // 商业模式模型选择
    if (files.length === 0) {
      // 纯文字对话
      if (mode === 'DEEP') {
        defaultModel = 'gemini-3.1-flash-lite';  // 深度模式
      } else {
        defaultModel = 'deepseek-v3.2';  // 极速/逻辑模式（性价比高）
      }
    } else {
      // 有图片的多模态对话
      defaultModel = 'gemini-3.1-flash-lite';
    }
  } else {
    // 开发模式：使用 Gemini 官方模型
    if (mode === 'DEEP') {
      defaultModel = 'gemini-3-pro-preview';
    } else if (mode === 'ADVANCED') {
      defaultModel = 'gemini-3-flash-preview';
    } else {
      defaultModel = 'gemini-1.5-flash';
    }
  }

  const requestedModel = getModelName(modelConfig, defaultModel);
  const { ai, modelId, node, apiKey } = getAI(modelConfig, requestedModel);

  const systemInstruction = instructions.CREATIVE_CONSULTANT;

  // 如果是非官方节点且不是 Google Cloud，尝试使用 OpenAI 协议
  if (node && node.provider !== "Google Cloud") {
    try {
      // 构建用户消息内容（支持文本+图片）
      const userContent: any[] = [{ type: "text", text: prompt }];
      for (const f of files) {
        let mimeType = f.mimeType || f.type;
        if (f.data && mimeType) {
          // 修复不完整的 MIME 类型
          if (mimeType === 'image/' || mimeType === 'image' || mimeType.length <= 6) {
            mimeType = 'image/png';
          } else if (!mimeType.startsWith('image/')) {
            mimeType = 'image/' + mimeType;
          }

          if (mimeType.startsWith('image/')) {
            const dataUrl = f.data.startsWith('data:') ? f.data : `data:${mimeType};base64,${f.data}`;
            userContent.push({ type: "image_url", image_url: { url: dataUrl } });
          }
        }
      }

      // 构建历史消息（包含图片）
      const historyMessages = history.map(h => {
        const role = h.role === 'model' ? 'assistant' : h.role;
        const hasImages = h.parts.some((p: any) => p.inlineData && p.inlineData.mimeType);
        if (hasImages) {
          const content: any[] = [];
          for (const part of h.parts) {
            if (part.text) {
              content.push({ type: "text", text: part.text });
            } else if (part.inlineData && part.inlineData.mimeType) {
              let mimeType = part.inlineData.mimeType;
              if (mimeType === 'image/' || mimeType === 'image') {
                mimeType = 'image/png';
              } else if (!mimeType.startsWith('image/')) {
                mimeType = 'image/' + mimeType;
              }

              if (mimeType.startsWith('image/')) {
                const dataUrl = part.inlineData.data.startsWith('data:')
                  ? part.inlineData.data
                  : `data:${mimeType};base64,${part.inlineData.data}`;
                content.push({ type: "image_url", image_url: { url: dataUrl } });
              }
            }
          }
          return { role, content };
        }
        return { role, content: h.parts[0].text };
      });

      const messages = [
        { role: "system", content: systemInstruction },
        ...historyMessages,
        { role: "user", content: userContent }
      ];

      // 详细日志输出
      const proxiedUrl = getProxiedUrl(node.url, true);
      console.log(`%c[Chat Gateway] 正在连接 ${node.provider}...`, 'color: #4f46e5; font-weight: bold;');
      console.log(`[Chat Gateway] URL: ${proxiedUrl}/chat/completions`);
      console.log(`[Chat Gateway] Model: ${modelId}`);
      console.log(`[Chat Gateway] 图片数量: ${files.length}`);
      console.log(`[Chat Gateway] 系统指令: ${systemInstruction.substring(0, 100)}...`);

      const response = await fetchWithRetry(`${proxiedUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
          // Authorization 头由后端代理自动添加，x-user-id 由 fetchWithRetry 自动注入
        },
        body: JSON.stringify({
          model: modelId,
          messages: messages,
          max_tokens: 1024
        }),
        signal
      }, 3);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const errorMsg = errorData.error?.message || response.statusText;
        throw new Error(`Gateway Error: ${errorMsg} (Status: ${response.status})`);
      }
      const data = await response.json();
      const text = data.choices[0].message.content;

      // 构建包含图片的 partsSent，用于在聊天气泡中显示图片
      const partsSent: any[] = [{ text: prompt }];
      for (const f of files) {
        if (f.data && f.mimeType) {
          partsSent.push({ inlineData: { mimeType: f.mimeType, data: f.data } });
        }
      }

      return {
        text: text,
        partsSent: partsSent,
        sources: []
      };
    } catch (err: any) {
      console.error("Gateway Chat Error:", err);
      // 商业版友好错误提示
      let errorMessage = "聊天失败";
      if (err.message.includes("TypeError") || err.message.includes("failed to fetch")) {
        errorMessage = "聊天失败：网络连接异常，请检查您的网络连接后重试";
      } else if (err.message.includes("401") || err.message.includes("Unauthorized")) {
        errorMessage = "聊天失败：API Key 无效或已过期，请检查 API Key 配置";
      } else if (err.message.includes("403") || err.message.includes("Forbidden")) {
        errorMessage = "聊天失败：权限不足，可能是 API Key 权限配置问题";
      } else if (err.message.includes("429") || err.message.includes("rate limit")) {
        errorMessage = "聊天失败：请求频率过高，请稍后重试";
      } else if (err.message.includes("500") || err.message.includes("Internal Server Error")) {
        errorMessage = "聊天失败：第三方服务内部错误，请稍后重试";
      } else {
        errorMessage = `聊天失败：${err.message || '未知错误'}`;
      }
      throw new Error(errorMessage);
    }
  }

  const chatConfig: any = {
    systemInstruction: systemInstruction,
    maxOutputTokens: 1024,
  };

  if (modelId?.includes("gemini-3")) {
    chatConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }

  const chatSession = ai.chats.create({
    model: modelId!,
    config: chatConfig,
    history: history.length > 0 ? history : undefined
  });

  const parts: any[] = [{ text: prompt }];
  for (const f of files) {
    const mimeType = f.mimeType || f.type;
    if (f.data && mimeType) {
      const dataUrl = f.data.startsWith('data:') ? f.data : `data:${mimeType};base64,${f.data}`;
      // 通过 canvas 重绘剥离 C2PA 等元数据，避免 Gemini base64 解码失败
      const stripped = await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          canvas.getContext('2d')!.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/jpeg', 0.92));
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
      });
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: stripped.split(',')[1] } });
    }
  }

  const response = await chatSession.sendMessage({ message: parts });
  reportTokens(response.usageMetadata);
  return {
    text: response.text,
    partsSent: parts,
    sources: response.candidates?.[0]?.groundingMetadata?.groundingChunks?.map((c: any) => ({
      title: c.web?.title || 'External Source',
      uri: c.web?.uri || ''
    })) || []
  };
}
