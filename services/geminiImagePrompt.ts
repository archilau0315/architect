// 多颜色遮罩定义
const MASK_COLORS = [
  { name: 'white', rgb: { r: 255, g: 255, b: 255 }, hex: '#FFFFFF' },
  { name: 'red', rgb: { r: 255, g: 0, b: 0 }, hex: '#FF0000' },
  { name: 'green', rgb: { r: 0, g: 255, b: 0 }, hex: '#00FF00' },
  { name: 'blue', rgb: { r: 0, g: 0, b: 255 }, hex: '#0000FF' },
  { name: 'yellow', rgb: { r: 255, g: 255, b: 0 }, hex: '#FFFF00' },
  { name: 'cyan', rgb: { r: 0, g: 255, b: 255 }, hex: '#00FFFF' },
];

// 检测遮罩中存在的颜色（单次遍历所有像素，同时匹配所有颜色）
const detectMaskColors = async (maskDataUrl: string): Promise<typeof MASK_COLORS> => {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();

    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx!.drawImage(img, 0, 0);

      const data = ctx!.getImageData(0, 0, canvas.width, canvas.height).data;
      const tolerance = 30;
      const found = new Set<string>();

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        for (const c of MASK_COLORS) {
          if (!found.has(c.name) &&
              Math.abs(r - c.rgb.r) <= tolerance &&
              Math.abs(g - c.rgb.g) <= tolerance &&
              Math.abs(b - c.rgb.b) <= tolerance) {
            found.add(c.name);
          }
        }
        if (found.size === MASK_COLORS.length) break; // 全部找到，提前退出
      }

      resolve(MASK_COLORS.filter(c => found.has(c.name)));
    };

    img.src = maskDataUrl;
  });
};

// 把彩色遮罩叠加到底图上（半透明显示，用于语义遮盖方式）
const overlayMaskOnBaseImage = async (baseImageDataUrl: string, maskDataUrl: string, opacity: number = 0.5): Promise<string> => {
  return new Promise((resolve) => {
    const baseImg = new Image();
    baseImg.onload = () => {
      const maskImg = new Image();
      maskImg.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = baseImg.width;
        canvas.height = baseImg.height;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
          resolve(baseImageDataUrl);
          return;
        }

        // 1. 先绘制底图
        ctx.drawImage(baseImg, 0, 0);

        // 2. 在底图上叠加遮罩（半透明）
        ctx.globalAlpha = opacity;
        if (maskImg.width === baseImg.width && maskImg.height === baseImg.height) {
          ctx.drawImage(maskImg, 0, 0);
        } else {
          console.warn(`[语义遮盖] 遮罩尺寸不匹配: 遮罩 ${maskImg.width}x${maskImg.height}, 底图 ${baseImg.width}x${baseImg.height}`);
          ctx.drawImage(maskImg, 0, 0, baseImg.width, baseImg.height);
        }
        ctx.globalAlpha = 1.0;

        // 3. 输出为 JPEG
        const resultDataUrl = canvas.toDataURL('image/jpeg', 0.92);
        console.log(`[语义遮盖] 已将遮罩叠加到底图，尺寸: ${canvas.width}x${canvas.height}`);
        resolve(resultDataUrl);
      };
      maskImg.onerror = () => {
        console.error('[语义遮盖] 遮罩图片加载失败');
        resolve(baseImageDataUrl);
      };
      maskImg.src = maskDataUrl;
    };
    baseImg.onerror = () => {
      console.error('[语义遮盖] 底图加载失败');
      resolve(baseImageDataUrl);
    };
    baseImg.src = baseImageDataUrl;
  });
};

const STATIC_QUALITY_SUFFIX = ", masterpiece, 8k resolution, highly detailed, professional lighting, sharp focus";

export interface BuildImagePartsParams {
  prompt: string;
  size: string;
  targetSizeLabel: string;
  isComposite: boolean;
  baseRefs: string[];
  slotARefs: string[];
  slotBRefs: string[];
  styleRefs: string[];
  maskB?: string;
  maskA?: string;
  inpaintPrompt?: string;
  baseRefsOriginalSizes?: { width: number; height: number }[];
  isUpscale?: boolean;
  donorRefs?: string[];
  compress: (dataUrl: string, forInpainting?: boolean) => Promise<string>;
}

export interface BuildImagePartsResult {
  parts: any[];
  hasBaseImage: boolean;
  originalImageWidth: number;
  originalImageHeight: number;
}

/**
 * 依据任务类型（放大 / 语义遮盖 / 供体受体 / 基因重组 / 常规）构建图像请求的 parts。
 * 逻辑等价于拆分前 generateImage 内部的构建流程。
 */
export const buildImageParts = async (params: BuildImagePartsParams): Promise<BuildImagePartsResult> => {
  const {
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
  } = params;

  const parts: any[] = [];

  // 检查是否有底图需要缓存
  let baseImageCacheId: string | null = null;
  let hasBaseImage = false;
  let originalImageWidth = 1024; // 原始图像宽度
  let originalImageHeight = 1024; // 原始图像高度

  // 如果传入了原始图像尺寸，使用传入的尺寸
  if (baseRefsOriginalSizes && baseRefsOriginalSizes.length > 0) {
    originalImageWidth = baseRefsOriginalSizes[0].width;
    originalImageHeight = baseRefsOriginalSizes[0].height;
    hasBaseImage = true;
    console.log(`使用传入的原始图像尺寸: ${originalImageWidth}x${originalImageHeight}`);
  }

  // 核心逻辑对位：图像放大 (Upscale)
  // 注意：baseRefs[0].includes(",") 用于检测是否为有效的 base64 data URL
  if (isUpscale && baseRefs.length > 0 && (baseRefs[0].includes(",") || baseRefs[0].startsWith("data:"))) {
    hasBaseImage = true;

    // 获取原始图像尺寸
    try {
      const img = new Image();
      const imagePromise = new Promise<{width: number, height: number}>((resolve) => {
        img.onload = () => resolve({ width: img.width, height: img.height });
        img.onerror = () => resolve({ width: 1024, height: 1024 });
        img.src = baseRefs[0];
      });
      const { width, height } = await imagePromise;
      originalImageWidth = width;
      originalImageHeight = height;
      console.log(`[放大模式] 原始图像尺寸: ${width}x${height}`);
    } catch (e) {
      console.warn("[放大模式] 获取尺寸失败", e);
    }

    // 放大专用提示词 - 强调必须基于底图进行超分辨率重建
    const upscalePrompt = `[IMAGE UPSCALE TASK - CRITICAL INSTRUCTION]
You are performing a super-resolution upscaling operation on the reference image provided.
TARGET RESOLUTION: ${size} (${targetSizeLabel || 'high resolution'})
ORIGINAL IMAGE SIZE: ${originalImageWidth || 'unknown'}x${originalImageHeight || 'unknown'}

MANDATORY REQUIREMENTS:
1. This is an UPSACLE operation - you MUST use the provided reference image as the SOURCE
2. Reconstruct/enhance the EXACT same image at higher resolution
3. Preserve ALL original content: composition, objects, colors, lighting, style
4. Do NOT generate a new image - enhance the existing one
5. Improve sharpness, detail, and clarity while maintaining 100% fidelity to source
6. Output must be recognizable as an enhanced version of the input

The attached image IS the source material for this upscale operation.`;

    // 使用高质量压缩（放大需要保留更多细节）
    const upscaledImageData = await compress(baseRefs[0], true);

    parts.push({ text: upscalePrompt });
    parts.push({ inlineData: { mimeType: "image/jpeg", data: upscaledImageData } });

    console.log("[放大模式] 已准备放大请求，目标尺寸:", size, ", 底图已附加到 parts");
  }
  // 核心逻辑对位：局部重绘 (Normal Mode Inpainting) - 语义遮盖方式
  // 【BUG修复】当存在供体图像时，优先进入供体/受体模式，不走语义遮盖
  else if (maskB && baseRefs.length > 0 && (baseRefs[0].includes(",") || baseRefs[0].startsWith("data:")) && (!Array.isArray(donorRefs) || donorRefs.length === 0)) {
    hasBaseImage = true;

    // 在压缩之前获取原始图像的尺寸
    try {
      const img = new Image();
      const imagePromise = new Promise<{width: number, height: number}>((resolve) => {
        img.onload = () => {
          console.log(`图像加载成功，尺寸: ${img.width}x${img.height}`);
          resolve({ width: img.width, height: img.height });
        };
        img.onerror = (e) => {
          console.error("图像加载失败", e);
          resolve({ width: 1024, height: 1024 });
        };
        img.src = baseRefs[0];
        console.log(`开始加载图像，src长度: ${baseRefs[0].length}`);
      });

      const { width, height } = await imagePromise;
      originalImageWidth = width;
      originalImageHeight = height;
      console.log(`原始底图尺寸: ${width}x${height}`);
    } catch (e) {
      console.warn("获取原始底图尺寸失败，使用默认尺寸", e);
    }

    // 检测遮罩中存在的颜色
    let detectedColors: { name: string; rgb: { r: number; g: number; b: number }; hex: string }[] = [];
    try {
      detectedColors = await detectMaskColors(maskB);
      console.log(`[语义遮盖] 检测到 ${detectedColors.length} 种颜色: ${detectedColors.map(c => c.name).join(', ')}`);
    } catch (e) {
      console.warn("[语义遮盖] 颜色检测失败，使用默认描述", e);
      detectedColors = [];
    }

    // 语义遮盖方式：把遮罩叠加到底图上，生成一张合成图
    let overlayedImage: string;
    try {
      overlayedImage = await overlayMaskOnBaseImage(baseRefs[0], maskB, 0.35);
    } catch (e) {
      console.error("[语义遮盖] 遮罩叠加失败，使用原始底图", e);
      overlayedImage = baseRefs[0];
    }
    const compressedOverlay = await compress(overlayedImage, true);

    const inpaintInstruction = inpaintPrompt || prompt;

    // 构建颜色描述
    let colorDescription = '';
    if (detectedColors.length === 1) {
      const colorName = detectedColors[0].name;
      const colorNameCN = colorName === 'white' ? '白色' :
                         colorName === 'red' ? '红色' :
                         colorName === 'green' ? '绿色' :
                         colorName === 'blue' ? '蓝色' :
                         colorName === 'yellow' ? '黄色' :
                         colorName === 'cyan' ? '青色' : colorName;
      colorDescription = `${colorNameCN}标记区域`;
    } else {
      colorDescription = '彩色标记区域';
    }

    // 语义遮盖提示词：通过自然语言描述修改位置
    const semanticInpaintPrompt = `请修改这张图片中【${colorDescription}】的内容：${inpaintInstruction}

【重要要求】
1. 只修改图片中${colorDescription}标记区域的内容，修改内容必须位于原标记位置
2. 图片中其他所有区域必须保持完全不变
3. 不要在最终结果中显示任何标记或遮罩
4. 严格保持原图的色彩和明暗关系，不要改变整体色调、亮度和对比度
5. 新生成的内容应与周围区域的亮度和色调保持一致
6. 输出一张完整的、自然的图片`;

    parts.push({ text: semanticInpaintPrompt + STATIC_QUALITY_SUFFIX });
    parts.push({ inlineData: { mimeType: "image/jpeg", data: compressedOverlay } });

    console.log("[语义遮盖] 已将遮罩叠加到底图，发送合成图+语义提示词");
    console.log("[语义遮盖] 提示词:", semanticInpaintPrompt.substring(0, 100) + "...");
  }
  // 核心逻辑对位：供体/受体模式 (Donor -> Recipient)
  else if (donorRefs && Array.isArray(donorRefs) && donorRefs.length > 0 && baseRefs.length > 0) {
    console.log(`[供体/受体] 进入供体-受体模式，供体: ${donorRefs.length}张, 受体: ${baseRefs.length}张`);

    // 添加受体图像
    parts.push({ text: "目标图像（在此图上进行修改）:" });
    for (const baseRef of baseRefs) {
      if (baseRef.includes(",")) {
        try {
          parts.push({ inlineData: { mimeType: "image/jpeg", data: await compress(baseRef, true) } });
        } catch (e) {
          console.warn("[供体/受体] 受体图像压缩失败，跳过:", e);
        }
      }
    }

    // 添加受体遮罩
    if (maskB && maskB.includes(",")) {
      parts.push({ text: "受体遮罩（目标修改区域）:" });
      parts.push({ inlineData: { mimeType: "image/png", data: maskB.split(",")[1] } });
    }

    // 添加供体图像
    parts.push({ text: "参考供体图像（提取此图内容用于填充）:" });
    for (const donorRef of donorRefs) {
      if (donorRef.includes(",")) {
        try {
          const compressed = await compress(donorRef, true);
          parts.push({ inlineData: { mimeType: "image/jpeg", data: compressed } });
        } catch (e) {
          console.warn("[供体/受体] 供体图像压缩失败，跳过:", e);
        }
      }
    }

    // 添加供体遮罩
    if (maskA && maskA.includes(",")) {
      parts.push({ text: "供体遮罩（提取此区域内容）:" });
      parts.push({ inlineData: { mimeType: "image/png", data: maskA.split(",")[1] } });
    }

    // 构建供体-受体融合提示词
    const donorRecipientPrompt = `请从供体图像提取内容，填充到目标图像的指定区域：${inpaintPrompt || prompt}

【重要要求】
1. 仔细分析供体图像的内容、风格和细节
2. 将供体图像的相关内容提取并融合到目标图像的标记区域
3. 图像中其他所有区域必须保持完全不变
4. 不要在最终结果中显示任何标记或遮罩
5. 新生成的内容应与周围区域的亮度和色调保持一致
6. 输出一张完整的、自然的图片` + STATIC_QUALITY_SUFFIX;

    parts.unshift({ text: donorRecipientPrompt });
  }
  // 核心逻辑对位：基因重组 (A->B Synthesis)
  else if (isComposite) {
    parts.push({ text: `Merge features from A into B following this directive: ${prompt}${STATIC_QUALITY_SUFFIX}` });
    if (slotARefs.length > 0 && slotARefs[0].includes(",")) {
      parts.push({ text: "Reference A (Morphology):" });
      parts.push({ inlineData: { mimeType: "image/jpeg", data: await compress(slotARefs[0]) } });
    }
    if (maskA && maskA.includes(",")) {
      parts.push({ text: "Mask A (Source region):" });
      parts.push({ inlineData: { mimeType: "image/png", data: maskA.split(",")[1] } });
    }
    if (slotBRefs.length > 0 && slotBRefs[0].includes(",")) {
      parts.push({ text: "Reference B (Context):" });
      parts.push({ inlineData: { mimeType: "image/jpeg", data: await compress(slotBRefs[0]) } });
    }
    if (maskB && maskB.includes(",")) {
      parts.push({ text: "Mask B (Target region):" });
      parts.push({ inlineData: { mimeType: "image/png", data: maskB.split(",")[1] } });
    }
    for (let i = 0; i < styleRefs.length; i++) {
      const s = styleRefs[i];
      if (s.includes(",")) {
        parts.push({ text: `Style ${i+1}:` });
        parts.push({ inlineData: { mimeType: "image/jpeg", data: await compress(s) } });
      }
    }
  }
  // 常规模式：全域渲染与风格参考
  else {
    console.log(`[常规模式] baseRefs 数量: ${baseRefs.length}, baseRefsOriginalSizes:`, baseRefsOriginalSizes);

    // 检测是否是建筑渲染工作流（2张底图：线稿 + 语义分割图）
    const isArchitecturalRendering = baseRefs.length >= 2 &&
                                      baseRefs[0].includes(",") &&
                                      baseRefs[1].includes(",");

    if (isArchitecturalRendering) {
      // 建筑渲染工作流：鸟瞰图检测 + 线稿增强 + 材质边界提取 + Agent分析 + 构图约束 + 颜色边界
      console.log("[建筑渲染工作流] 检测到线稿 + 语义分割图模式");

      // 获取图像尺寸
      let sketchWidth = 1024, sketchHeight = 1024;
      try {
        const img = new Image();
        const imagePromise = new Promise<{width: number, height: number}>((resolve) => {
          img.onload = () => resolve({ width: img.width, height: img.height });
          img.onerror = () => resolve({ width: 1024, height: 1024 });
          img.src = baseRefs[0];
        });
        const dims = await imagePromise;
        sketchWidth = dims.width;
        sketchHeight = dims.height;
        originalImageWidth = sketchWidth;
        originalImageHeight = sketchHeight;
        hasBaseImage = true;
        console.log(`[建筑渲染] 原始尺寸: ${sketchWidth}x${sketchHeight}`);
      } catch (e) {
        console.warn("[建筑渲染] 获取尺寸失败", e);
      }

      // 简化的建筑渲染工作流：直接传递线稿和语义分割图
      // 第三方网关会使用 image 字段传递底图，更容易保持一致

      // 解析用户自定义颜色-材质映射
      const parseColorMapping = (input: string): Record<string, string> => {
        const mapping: Record<string, string> = {};
        const regex = /(红色|蓝色|绿色|黄色|紫色|白色|黑色|粉色|橙色|青色|灰色)=([^,，。；;]+)/g;
        let match;
        while ((match = regex.exec(input)) !== null) {
          mapping[match[1]] = match[2].trim();
        }
        return mapping;
      };

      // 获取用户自定义颜色-材质映射（可选）
      const userMapping = parseColorMapping(prompt);

      // 构建建筑渲染提示词（颜色映射为可选功能，不强制要求）
      let architecturalPrompt = `${prompt}

【建筑渲染工作流 - 必须严格遵循底图】

【重要说明】
- 第一张图片是线稿/草图，必须严格遵循其轮廓、位置、形状
- 第二张图片是语义分割图，请根据图中各区域的颜色分配合理的材质和风格`;

      // 如果用户提供了颜色-材质映射，则附加说明；否则让 AI 自由处理
      if (Object.keys(userMapping).length > 0) {
        const colorMappingDescription = Object.entries(userMapping)
          .map(([color, material]) => `• ${color}区域 = ${material}`)
          .join('\n');
        architecturalPrompt += `
\n- 用户指定了以下颜色区域的材质：
${colorMappingDescription}
- 请优先按上述映射处理对应区域`;
      } else {
        architecturalPrompt += `\n- 请根据提示词中的材质和风格描述，灵活处理图中各区域的渲染效果`;
      }

      architecturalPrompt += `

【绝对约束】
- 输出必须与底图完全一致
- 所有元素的位置、形状、比例必须保持
- 颜色边界必须清晰，无模糊或偏移
- 透视关系必须全局一致`;

      parts.push({ text: architecturalPrompt + STATIC_QUALITY_SUFFIX });

      // 添加线稿图片
      const lineArtData = await compress(baseRefs[0]);
      parts.push({ text: "【线稿/草图 - 必须严格遵循轮廓、位置、形状】" });
      parts.push({ inlineData: { mimeType: "image/jpeg", data: lineArtData } });

      // 添加语义分割图
      const segmentationData = await compress(baseRefs[1]);
      parts.push({ text: "【语义分割图 - 颜色边界必须清晰保留】" });
      parts.push({ inlineData: { mimeType: "image/jpeg", data: segmentationData } });

      console.log("[建筑渲染工作流] 完成");
    } else {
      // 普通模式：单张底图或无底图
      // 如果有底图，添加构图约束
      if (baseRefs.length > 0 && baseRefs[0].includes(",")) {
        // 获取底图尺寸
        let baseWidth = 1024, baseHeight = 1024;
        try {
          const img = new Image();
          const imagePromise = new Promise<{width: number, height: number}>((resolve) => {
            img.onload = () => resolve({ width: img.width, height: img.height });
            img.onerror = () => resolve({ width: 1024, height: 1024 });
            img.src = baseRefs[0];
          });
          const dims = await imagePromise;
          baseWidth = dims.width;
          baseHeight = dims.height;
          originalImageWidth = baseWidth;
          originalImageHeight = baseHeight;
          hasBaseImage = true;
          console.log(`[普通模式] 底图尺寸: ${baseWidth}x${baseHeight}`);
        } catch (e) {
          console.warn("[普通模式] 获取尺寸失败", e);
        }

        // 简化的提示词
        const simplePrompt = `${prompt}

【构图约束】
- 输出尺寸应与底图比例一致
- 保持底图的构图和布局
- 不要裁剪或改变画幅`;

        console.log("[普通模式] 宽高比:", baseWidth, "x", baseHeight);

        parts.push({ text: simplePrompt + STATIC_QUALITY_SUFFIX });

        // 添加底图
        for (const r of baseRefs.slice(0, 2)) {
          if (r.includes(",")) {
            const baseImageData = await compress(r);
            parts.push({ inlineData: { mimeType: "image/jpeg", data: baseImageData } });
          }
        }
      } else {
        // 无底图，使用原始提示词
        parts.push({ text: prompt + STATIC_QUALITY_SUFFIX });
      }
    }

    // 风格参考图
    for (const r of styleRefs.slice(0, 1)) {
      if (r.includes(",")) {
        parts.push({ inlineData: { mimeType: "image/jpeg", data: await compress(r) } });
      }
    }
  }

  return { parts, hasBaseImage, originalImageWidth, originalImageHeight };
};
