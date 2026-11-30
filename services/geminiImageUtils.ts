/**
 * 图像工具：压缩、裁剪、水印
 */

export const compressImage = async (dataUrl: string, maxSize: number = 1024, quality: number = 0.85): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      let width = img.width;
      let height = img.height;
      const max = maxSize;

      if (width > max || height > max) {
        if (width > height) {
          height = Math.round(height * (max / width));
          width = max;
        } else {
          width = Math.round(width * (max / height));
          height = max;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

/**
 * 将图片居中裁剪为目标比例（用于视频底图与目标比例对齐）
 * @param dataUrl 原始图片的 base64 data URL
 * @param targetRatio 目标比例，如 "16:9"、"9:16"、"1:1"、"4:3"、"3:4"、"21:9"
 * @param maxSize 裁剪后最大边长（默认 1024，匹配视频 API 要求）
 * @param quality 输出 JPEG 质量
 * @returns 裁剪后的 base64 data URL
 */
export const cropImageToRatio = (dataUrl: string, targetRatio: string, maxSize: number = 1024, quality: number = 0.92): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const srcW = img.width;
      const srcH = img.height;

      // 解析目标比例
      const [rw, rh] = targetRatio.split(':').map(Number);
      if (!rw || !rh || rw <= 0 || rh <= 0) {
        console.warn('[cropImageToRatio] 无效比例:', targetRatio, '返回原图');
        resolve(dataUrl);
        return;
      }
      const targetAspect = rw / rh;
      const srcAspect = srcW / srcH;

      // 计算裁剪区域（居中裁剪）
      let cropX = 0, cropY = 0, cropW = srcW, cropH = srcH;
      if (srcAspect > targetAspect) {
        // 原图更宽 → 裁左右
        cropW = Math.round(srcH * targetAspect);
        cropX = Math.round((srcW - cropW) / 2);
      } else if (srcAspect < targetAspect) {
        // 原图更高 → 裁上下
        cropH = Math.round(srcW / targetAspect);
        cropY = Math.round((srcH - cropH) / 2);
      }

      // 缩放到目标尺寸
      let outW = cropW, outH = cropH;
      if (outW > maxSize || outH > maxSize) {
        if (outW > outH) {
          outH = Math.round(outH * (maxSize / outW));
          outW = maxSize;
        } else {
          outW = Math.round(outW * (maxSize / outH));
          outH = maxSize;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) { resolve(dataUrl); return; }

      // 先裁剪再绘制到输出画布
      ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

      const result = canvas.toDataURL("image/jpeg", quality);
      console.log(`[cropImageToRatio] ${srcW}x${srcH} → 裁为${targetRatio} → ${outW}x${outH}`);
      resolve(result);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

export const applyWatermark = async (base64: string): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(base64);

      // 1. 绘制原图
      ctx.drawImage(img, 0, 0);

      // 2. 绘制 Logo 水印 (左下角)
      const logo = new Image();
      logo.crossOrigin = "anonymous";
      logo.onload = () => {
        const logoWidth = canvas.width * 0.15; // 占宽度的 15%
        const logoHeight = (logo.height / logo.width) * logoWidth;
        ctx.globalAlpha = 0.5; // 50%透明度
        ctx.drawImage(logo, 20, canvas.height - logoHeight - 20, logoWidth, logoHeight);

        // 3. 绘制文字水印 (右下角)
        ctx.globalAlpha = 0.5;
        const fontSize = Math.max(12, canvas.width * 0.02);
        ctx.font = `bold ${fontSize}px Inter, sans-serif`;
        ctx.fillStyle = "white";
        ctx.textAlign = "right";
        const timestamp = new Date().toISOString().split('T')[0];
        const text = `AI Generated | Chief Image Architect | ${timestamp}`;
        ctx.fillText(text, canvas.width - 20, canvas.height - 20);

        resolve(canvas.toDataURL("image/png"));
      };
      logo.onerror = () => {
        // 如果 Logo 加载失败，仅绘制文字
        ctx.globalAlpha = 0.5;
        const fontSize = Math.max(12, canvas.width * 0.02);
        ctx.font = `bold ${fontSize}px Inter, sans-serif`;
        ctx.fillStyle = "white";
        ctx.textAlign = "right";
        ctx.fillText("AI Generated | Chief Image Architect", canvas.width - 20, canvas.height - 20);
        resolve(canvas.toDataURL("image/png"));
      };
      logo.src = "/public/LOGOkbitwater.png";
    };
    img.src = base64;
  });
};
