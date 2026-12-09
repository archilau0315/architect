/**
 * 卡片内容渲染（v3 · 深色专业工具风）
 * 按类型展示：对话文本 / 图片 / 视频 / PPT 文件 / HTML 文件。
 * 结构：标题行（类型图标 + 标题 + 状态）→ 内容区 → 底部提示。
 */
import React from 'react';
import { Code2, Image as ImageIcon, MessageSquare, Presentation, Video } from 'lucide-react';
import { cardLabel, statusLabel } from '../ui/i18n';
import { useStudioUi } from '../ui/theme';
import { StudioCardData, StudioCardKind } from './types';

const KIND_ICON: Record<StudioCardKind, React.ReactNode> = {
  chat: <MessageSquare size={12} />,
  image: <ImageIcon size={12} />,
  video: <Video size={12} />,
  ppt: <Presentation size={12} />,
  html: <Code2 size={12} />
};

const CardBody: React.FC<{ data: StudioCardData }> = ({ data }) => {
  const { lang, t, p } = useStudioUi();
  const imageUrl =
    data.images?.[0]?.url ||
    (data.images?.[0]?.b64 ? `data:image/png;base64,${data.images[0].b64}` : '');
  const kind = (data.kind || 'chat') as StudioCardKind;

  const statusDot =
    data.status === 'running' ? 's-status-run animate-pulse' : data.status === 'failed' ? 's-status-err' : 's-status-ok';

  return (
    <div className={`flex h-full w-full flex-col overflow-hidden rounded-[14px] border ${p.card} ${p.cardBorder}`}>
      {/* 标题行 */}
      <div className={`flex h-10 shrink-0 items-center gap-2 border-b px-3 ${p.outline}`}>
        <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-[6px] ${p.container} ${p.textTertiary}`}>
          {KIND_ICON[kind]}
        </span>
        <span className={`min-w-0 truncate text-[12px] font-medium ${p.text}`}>
          {data.title || cardLabel(lang, kind)}
        </span>
        <span className={`ml-auto flex shrink-0 items-center gap-1.5 text-[10.5px] ${p.textTertiary}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} />
          {statusLabel(lang, data.status)}
        </span>
      </div>

      {/* 内容区 */}
      <div className="min-h-0 flex-1 overflow-hidden px-3 py-2.5">
        {data.prompt && kind !== 'chat' && (
          <div className={`line-clamp-2 text-[10.5px] leading-relaxed ${p.textTertiary}`}>
            {t('promptLabel')}：{data.prompt}
          </div>
        )}

        {kind === 'chat' && data.text && (
          <div className={`mt-2 h-full overflow-auto whitespace-pre-wrap text-[12px] leading-[1.65] ${p.textSecondary}`}>
            {data.text}
          </div>
        )}

        {kind === 'image' && imageUrl && (
          <div className={`mt-2 grid h-[calc(100%-1.75rem)] place-items-center overflow-hidden rounded-[8px] ${p.container}`}>
            <img src={imageUrl} alt={data.prompt} className="max-h-full max-w-full object-contain" />
          </div>
        )}

        {kind === 'video' && data.videoUrl && (
          <video src={data.videoUrl} controls className={`mt-2 max-h-full w-full rounded-[8px] ${p.container}`} />
        )}

        {(kind === 'ppt' || kind === 'html') && (
          <div className="mt-2 space-y-2">
            {data.text && <div className={`line-clamp-3 text-[11.5px] leading-relaxed ${p.textTertiary}`}>{data.text}</div>}
            {data.fileUrl ? (
              <a
                href={data.fileUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex h-8 items-center rounded-full px-3.5 text-[11.5px] font-medium ${
                  kind === 'ppt' ? p.primaryButton : p.tonal
                }`}
              >
                {kind === 'ppt' ? t('downloadPpt') : t('openPage')}
              </a>
            ) : (
              data.status === 'running' && <div className={`text-[11px] ${p.textTertiary}`}>{t('generatingFile')}</div>
            )}
          </div>
        )}

        {data.error && (
          <div className="s-error-box mt-2 line-clamp-3 rounded-[6px] px-2 py-1.5 text-[11px] leading-relaxed">
            {data.error}
          </div>
        )}
      </div>
    </div>
  );
};

export default CardBody;
