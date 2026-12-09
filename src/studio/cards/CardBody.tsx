/**
 * 卡片内容渲染（P1.5 · Material 3）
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

  const statusColor =
    data.status === 'running'
      ? 'text-[#f9ab00]'
      : data.status === 'failed'
        ? p.danger
        : 'text-[#188038]';

  return (
    <div className={`flex h-full w-full flex-col overflow-hidden rounded-2xl border ${p.card} ${p.cardBorder} shadow-sm`}>
      <div className={`flex items-center gap-2 border-b px-3 py-2 text-[11px] ${p.headerBorder}`}>
        <span className={`rounded-full px-2 py-0.5 ${p.containerHigh} ${p.textSecondary}`}>
          {cardLabel(lang, data.kind)}
        </span>
        <span className={statusColor}>{statusLabel(lang, data.status)}</span>
        {data.status === 'running' && <span className="ml-auto h-2 w-2 animate-pulse rounded-full bg-[#1a73e8]" />}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-hidden p-3">
        {data.prompt && (
          <div className={`line-clamp-2 text-[11px] ${p.textTertiary}`}>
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
          <div className="space-y-1 text-xs">
            {data.text && <div className={`line-clamp-3 ${p.textTertiary}`}>{data.text}</div>}
            {data.fileUrl ? (
              <a
                href={data.fileUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-block rounded-full px-3 py-1.5 text-[11px] font-medium ${p.tonal}`}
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

        {data.error && <div className={`text-[11px] ${p.danger}`}>{data.error}</div>}
      </div>
    </div>
  );
};

export default CardBody;
