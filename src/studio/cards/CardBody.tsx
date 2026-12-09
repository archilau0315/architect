/**
 * 卡片内容渲染（Gemini 玻璃风格）
 * 按类型展示：对话文本 / 图片 / 视频 / PPT 文件 / HTML 文件。
 */
import React from 'react';
import { cardLabel, statusLabel } from '../ui/i18n';
import { useStudioUi } from '../ui/theme';
import { StudioCardData } from './types';

const CardBody: React.FC<{ data: StudioCardData }> = ({ data }) => {
  const { lang, t, p } = useStudioUi();
  const imageUrl =
    data.images?.[0]?.url ||
    (data.images?.[0]?.b64 ? `data:image/png;base64,${data.images[0].b64}` : '');

  const statusText =
    data.status === 'running' ? 'text-[#f9ab00]' : data.status === 'failed' ? p.danger : 'text-[#34a853]';
  const statusDot =
    data.status === 'running' ? 'bg-[#f9ab00]' : data.status === 'failed' ? 'bg-[#ea4335]' : 'bg-[#34a853]';

  return (
    <div
      className={`flex h-full w-full flex-col overflow-hidden rounded-2xl border ${p.card} ${p.cardBorder}`}
    >
      {/* 顶部三色渐变细条 */}
      <div className={`h-[3px] w-full shrink-0 ${p.accent} opacity-80`} />

      <div className="flex shrink-0 items-center gap-2 px-3.5 pt-2.5 pb-1.5 text-[11px]">
        <span className={`rounded-full px-2 py-[3px] font-medium ${p.containerHigh} ${p.textSecondary}`}>
          {cardLabel(lang, data.kind)}
        </span>
        <span className={`flex items-center gap-1.5 ${statusText}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} />
          {statusLabel(lang, data.status)}
        </span>
        {data.status === 'running' && (
          <span className="ml-auto flex items-center gap-1 text-[10px] opacity-70">
            <span className="h-1 w-1 animate-ping rounded-full bg-[#f9ab00]" />
            <span className="h-1 w-1 animate-ping rounded-full bg-[#f9ab00] [animation-delay:150ms]" />
            <span className="h-1 w-1 animate-ping rounded-full bg-[#f9ab00] [animation-delay:300ms]" />
          </span>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-hidden px-3.5 pb-3">
        {data.prompt && (
          <div className={`line-clamp-2 text-[11px] leading-relaxed ${p.textTertiary}`}>
            {t('promptLabel')}：{data.prompt}
          </div>
        )}

        {data.kind === 'chat' && data.text && (
          <div className={`h-full overflow-auto whitespace-pre-wrap text-xs leading-relaxed ${p.text}`}>
            {data.text}
          </div>
        )}

        {data.kind === 'image' && imageUrl && (
          <img src={imageUrl} alt={data.prompt} className="max-h-full w-full rounded-xl object-contain" />
        )}

        {data.kind === 'video' && data.videoUrl && (
          <video src={data.videoUrl} controls className="max-h-full w-full rounded-xl" />
        )}

        {(data.kind === 'ppt' || data.kind === 'html') && (
          <div className="space-y-2 text-xs">
            {data.text && <div className={`line-clamp-3 leading-relaxed ${p.textTertiary}`}>{data.text}</div>}
            {data.fileUrl ? (
              <a
                href={data.fileUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-block rounded-full px-3.5 py-1.5 text-[11px] font-medium transition ${
                  data.kind === 'ppt' ? p.primaryButton : p.tonal
                }`}
              >
                {data.kind === 'ppt' ? t('downloadPpt') : t('openPage')}
              </a>
            ) : (
              data.status === 'running' && (
                <div className={`text-[11px] ${p.textTertiary}`}>{t('generatingFile')}</div>
              )
            )}
          </div>
        )}

        {data.error && <div className={`text-[11px] leading-relaxed ${p.danger}`}>{data.error}</div>}
      </div>
    </div>
  );
};

export default CardBody;
