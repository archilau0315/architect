/**
 * 卡片内容渲染（P1）
 * 按类型展示：对话文本 / 图片 / 视频 / PPT 文件 / HTML 文件
 */
import React from 'react';
import { CARD_LABELS, StudioCardData } from './types';

const statusText: Record<string, string> = {
  running: '生成中…',
  succeeded: '已完成',
  failed: '失败'
};

const statusColor: Record<string, string> = {
  running: 'text-sky-400',
  succeeded: 'text-emerald-400',
  failed: 'text-red-400'
};

const CardBody: React.FC<{ data: StudioCardData }> = ({ data }) => {
  const imageUrl = data.images?.[0]?.url || (data.images?.[0]?.b64 ? `data:image/png;base64,${data.images[0].b64}` : '');

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-200">
      <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5 text-[11px]">
        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-300">{CARD_LABELS[data.kind] || '卡片'}</span>
        <span className={statusColor[data.status] || 'text-zinc-400'}>{statusText[data.status] || data.status}</span>
        {data.status === 'running' && <span className="ml-auto animate-pulse text-zinc-500">处理中</span>}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-hidden p-3">
        {data.prompt && (
          <div className="line-clamp-2 text-[11px] text-zinc-400">要求：{data.prompt}</div>
        )}

        {data.kind === 'chat' && data.text && (
          <div className="h-full overflow-auto whitespace-pre-wrap text-xs leading-relaxed text-zinc-200">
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
            {data.text && <div className="line-clamp-3 text-zinc-400">{data.text}</div>}
            {data.fileUrl ? (
              <a
                href={data.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block rounded-md bg-blue-600 px-2.5 py-1 text-[11px] text-white hover:bg-blue-500"
              >
                {data.kind === 'ppt' ? '下载 PPTX' : '打开页面'}
              </a>
            ) : (
              data.status === 'running' && <div className="text-[11px] text-zinc-500">正在生成文件…</div>
            )}
          </div>
        )}

        {data.error && <div className="text-[11px] text-red-400">{data.error}</div>}
      </div>
    </div>
  );
};

export default CardBody;
