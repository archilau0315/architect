/**
 * 卡片内容渲染（P1）
 * 按类型展示：对话文本 / 图片 / 视频 / PPT 文件 / HTML 文件
 * 文案与配色跟随 Studio 语言与主题。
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
      ? 'text-sky-500'
      : data.status === 'failed'
        ? p.danger
        : 'text-emerald-500';

  return (
    <div className={`flex h-full w-full flex-col overflow-hidden rounded-xl border ${p.card} ${p.cardBorder}`}>
      <div className={`flex items-center gap-2 border-b px-3 py-1.5 text-[11px] ${p.cardHeader}`}>
        <span className={`rounded px-1.5 py-0.5 ${p.chip}`}>{cardLabel(lang, data.kind)}</span>
        <span className={statusColor}>{statusLabel(lang, data.status)}</span>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-hidden p-3">
        {data.prompt && (
          <div className={`line-clamp-2 text-[11px] ${p.textFaint}`}>
            {t('promptLabel')}：{data.prompt}
          </div>
        )}

        {data.kind === 'chat' && data.text && (
          <div className={`h-full overflow-auto whitespace-pre-wrap text-xs leading-relaxed ${p.text}`}>
            {data.text}
          </div>
        )}

        {data.kind === 'image' && imageUrl && (
          <img src={imageUrl} alt={data.prompt} className="max-h-full w-full rounded-lg object-contain" />
        )}

        {data.kind === 'video' && data.videoUrl && (
          <video src={data.videoUrl} controls className="max-h-full w-full rounded-lg" />
        )}

        {(data.kind === 'ppt' || data.kind === 'html') && (
          <div className="space-y-1 text-xs">
            {data.text && <div className={`line-clamp-3 ${p.textFaint}`}>{data.text}</div>}
            {data.fileUrl ? (
              <a
                href={data.fileUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-block rounded-md px-2.5 py-1 text-[11px] ${p.primary}`}
              >
                {data.kind === 'ppt' ? t('downloadPpt') : t('openPage')}
              </a>
            ) : (
              data.status === 'running' && (
                <div className={`text-[11px] ${p.textFaint}`}>{t('generatingFile')}</div>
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
