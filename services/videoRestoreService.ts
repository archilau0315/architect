import { videoBlobService } from './videoBlobService.ts';

/**
 * 视频恢复（P0 4.6）
 * 根据上游任务 ID 重新获取可播放地址；纯请求逻辑，状态由组件维护。
 */
export const fetchRestoredVideoUrl = async (videoRef: string): Promise<string> => {
  console.log('[VideoRestore] 开始重新获取视频:', videoRef);

  // [修复] 增加端口 3000 判定，局域网 IP 访问 dev 也走 /aitools/architect 代理
  const isDev = window.location.hostname === 'localhost'
    || window.location.hostname === '127.0.0.1'
    || window.location.port === '3000';
  const apiBase = isDev ? '/aitools/architect' : `${window.location.origin}`;
  const proxiedUrl = `${apiBase}/api/ph8/openai/v1/videos/${videoRef}`;
  console.log('[VideoRestore] 请求URL:', proxiedUrl, `(环境: ${isDev ? '开发' : '生产'})`);

  const response = await fetch(proxiedUrl);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const statusData = await response.json();
  console.log('[VideoRestore] 获取视频状态:', statusData);

  const videoUrl = statusData.url
    || statusData.video_url
    || statusData.content_url
    || statusData.output?.url
    || statusData.data?.url;

  // 排除 your-domain / example.com 等占位地址
  const isValidUrl = videoUrl
    && !videoUrl.includes('your-domain')
    && !videoUrl.includes('example.com')
    && videoUrl.startsWith('http');

  if (isValidUrl) {
    console.log('[VideoRestore] 成功恢复视频:', videoUrl);
    if (videoUrl.startsWith('blob:')) videoBlobService.markAsPersistent(videoUrl);
    return videoUrl;
  }

  console.log('[VideoRestore] 视频 URL 无效，通过后端下载...', { videoUrl });
  const contentUrl = `${apiBase}/api/ph8/openai/v1/videos/${videoRef}/content`;
  const contentResponse = await fetch(contentUrl);
  if (!contentResponse.ok) throw new Error('无法获取视频内容');

  const arrayBuffer = await contentResponse.arrayBuffer();
  const contentType = contentResponse.headers.get('content-type') || 'video/mp4';
  const objectUrl = URL.createObjectURL(new Blob([arrayBuffer], { type: contentType }));
  videoBlobService.markAsPersistent(objectUrl);
  console.log('[VideoRestore] 成功下载并恢复视频:', objectUrl);
  return objectUrl;
};
