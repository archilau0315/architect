import { WatermarkUtils } from './watermarkService.ts';
import { incrementDownloadCount, requestProDownloadPermission } from './videoDownloadPolicy.ts';

/**
 * 视频下载流程（P0 4.6）
 * 水印、权限、确认与文件触发集中在这里，组件只负责界面反馈。
 */

const confirmMessages: Record<string, string> = {
  'zh-CN': "【标准下载】\n将为您生成带水印的视频版本。\n处理时间约需 10-30 秒，请耐心等待。\n\n确认下载带水印版本？",
  'en-US': "【Standard Download】\nA watermarked version will be generated for you.\nProcessing time is about 10-30 seconds, please wait.\n\nConfirm download watermarked version?",
  'ja-JP': "【スタンダードダウンロード】\n透かし付きバージョンを生成します。\n処理時間は10-30秒程度かかりますので、お待ちください。\n\n透かし付きバージョンをダウンロードしますか？",
  'ko-KR': "【표준 다운로드】\n워터마크가 있는 버전이 생성됩니다.\n처리 시간은 약 10-30초입니다. 기다려주세요.\n\n워터마크 버전 다운로드 확인?",
  'es-ES': "【Descarga Estándar】\nSe generará una versión con marca de agua.\nEl tiempo de procesamiento es de aproximadamente 10-30 segundos.\n\n¿Confirmar descarga de la versión con marca de agua?",
  'fr-FR': "【Téléchargement Standard】\nUne version avec filigrane sera générée pour vous.\nLe temps de traitement est d'environ 10-30 secondes.\n\nConfirmer le téléchargement de la version avec filigrane ?",
  'de-DE': "【Standard-Download】\nEs wird eine Version mit Wasserzeichen generiert.\nDie Verarbeitungszeit beträgt etwa 10-30 Sekunden.\n\nWatermark-Version herunterladen bestätigen?",
  'ru-RU': "【Стандартная загрузка】\nБудет сгенерирована версия с водяным знаком.\nВремя обработки около 10-30 секунд.\n\nПодтвердить загрузку версии с водяным знаком?",
};

const triggerDownload = (href: string, filename: string) => {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.click();
};

export interface DownloadResult {
  ok: boolean;
  message?: string;
}

/** 无水印下载：权限只由服务端 Session 决定，失败不放行 */
export const downloadProVideo = async (videoUrl: string): Promise<DownloadResult> => {
  try {
    const permission = await requestProDownloadPermission();
    if (!permission.allowed) {
      return { ok: false, message: permission.message || '权限不足，请升级套餐' };
    }
  } catch (serverErr) {
    console.warn('[Video Download] 后端验证失败:', serverErr);
    return { ok: false, message: '下载权限校验失败，请稍后重试' };
  }

  const confirmed = window.confirm('【版权合规声明】本视频仅限个人/合法使用。\n确认下载无水印高清原片？');
  if (!confirmed) return { ok: false };

  WatermarkUtils.logDownload({ imageId: Date.now().toString(), type: 'pro' });
  incrementDownloadCount();
  triggerDownload(videoUrl, `Architect_Motion_PRO_${Date.now()}.mp4`);
  return { ok: true };
};

export interface StandardDownloadOptions {
  videoUrl: string;
  watermarkedVideoUrl: string | null;
  language: string;
  onWatermarkStart?: () => void;
  onWatermarkEnd?: () => void;
  onWatermarked?: (url: string) => void;
}

/** 标准下载：必须拿到带水印结果，水印失败不回退原片 */
export const downloadStandardVideo = async ({
  videoUrl,
  watermarkedVideoUrl,
  language,
  onWatermarkStart,
  onWatermarkEnd,
  onWatermarked
}: StandardDownloadOptions): Promise<DownloadResult> => {
  WatermarkUtils.logDownload({ imageId: Date.now().toString(), type: 'standard' });

  const confirmed = window.confirm(confirmMessages[language] || confirmMessages['zh-CN']);
  if (!confirmed) return { ok: false };

  onWatermarkStart?.();
  try {
    if (watermarkedVideoUrl) {
      triggerDownload(watermarkedVideoUrl, `Architect_Motion_STD_${Date.now()}.mp4`);
      return { ok: true };
    }

    const { VideoWatermarkUtils } = await import('./videoWatermarkService');
    const result = await VideoWatermarkUtils.addWatermark(
      videoUrl,
      '/public/LOGOkbitwater.png',
      (progress: number) => { console.log('水印处理进度:', progress); }
    );
    onWatermarked?.(result.objectUrl);
    triggerDownload(result.objectUrl, `Architect_Motion_STD_${Date.now()}.mp4`);
    return { ok: true };
  } catch (error) {
    console.warn('[Video Download] 水印处理失败:', error);
    return { ok: false, message: '水印生成失败，请稍后重试。为保证版权合规，不会提供无水印原片。' };
  } finally {
    onWatermarkEnd?.();
  }
};
