/**
 * 卡片属性检查器（v4）
 * 只读展示选中卡片的类型、状态、提示词与产物入口。
 */
import React, { useState } from 'react';
import { Copy, ExternalLink, Square } from 'lucide-react';
import Chip from '../../ui/Chip';
import { StudioCardData, StudioCardKind } from '../cards/types';
import { cardLabel, statusLabel } from '../ui/i18n';
import { useStudioUi } from '../ui/theme';
import { cancelJob } from '../api/studioClient';

const KIND_LABEL: Record<StudioCardKind, string> = {
  chat: '对话',
  image: '图片',
  video: '视频',
  ppt: 'PPT',
  html: 'HTML',
  audio: '音频'
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--kb-line)' }}>
    <span className="kb-caption" style={{ width: 56, flex: 'none', paddingTop: 2 }}>{label}</span>
    <div style={{ minWidth: 0, flex: 1 }}>{children}</div>
  </div>
);

const CardInspector: React.FC<{ card: StudioCardData | null; onRerun?: () => void; onDelete?: () => void }> = ({ card, onRerun, onDelete }) => {
  const { lang } = useStudioUi();
  const [notice, setNotice] = useState('');

  const handleCancel = async () => {
    if (!card?.jobId) {
      setNotice('该卡片没有关联任务');
      return;
    }
    try {
      await cancelJob(card.jobId);
      setNotice('已请求取消，任务会在下一个检查点停止');
    } catch (err: any) {
      setNotice(err?.message || '取消失败');
    }
  };

  if (!card) {
    return (
      <div style={{ padding: '32px 8px', textAlign: 'center' }}>
        <p className="kb-body" style={{ margin: 0, color: 'var(--kb-text-2)' }}>未选中卡片</p>
        <p className="kb-caption" style={{ marginTop: 6 }}>在画布上点选一张卡片，这里会显示它的参数与产物。</p>
      </div>
    );
  }

  const tone = card.status === 'failed' ? 'err' : card.status === 'running' ? 'warn' : 'ok';
  const fileUrl = card.fileUrl || card.videoUrl || card.images?.[0]?.url || '';

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span className="kb-subtitle" style={{ fontSize: 14 }}>{card.title || cardLabel(lang, card.kind)}</span>
        <Chip tone={tone as 'ok' | 'warn' | 'err'} dot>{statusLabel(lang, card.status)}</Chip>
      </div>

      <Row label="类型"><span className="kb-body" style={{ fontSize: 13 }}>{KIND_LABEL[card.kind] || card.kind}</span></Row>
      <Row label="状态"><span className="kb-body" style={{ fontSize: 13 }}>{statusLabel(lang, card.status)}</span></Row>

      {(onRerun || onDelete) && (
        <div style={{ display: 'flex', gap: 6, margin: '10px 0' }}>
          {onRerun && (
            <button className="kb-btn kb-btn--tonal kb-btn--sm" onClick={onRerun}>重跑此节点</button>
          )}
          {onDelete && (
            <button className="kb-btn kb-btn--ghost kb-btn--sm" onClick={onDelete}>删除节点</button>
          )}
        </div>
      )}

      <Row label="提示词">
        <p className="kb-body" style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: 'var(--kb-text-2)', wordBreak: 'break-word' }}>
          {card.prompt || '—'}
        </p>
        {card.prompt && (
          <button
            className="kb-btn kb-btn--ghost kb-btn--sm"
            style={{ marginTop: 6, height: 28, padding: '0 8px' }}
            onClick={() => navigator.clipboard?.writeText(card.prompt)}
          >
            <Copy size={12} /> 复制
          </button>
        )}
      </Row>

      {card.text && card.kind === 'chat' && (
        <Row label="回答">
          <p className="kb-caption" style={{ margin: 0, maxHeight: 160, overflow: 'auto', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
            {card.text}
          </p>
        </Row>
      )}

      {card.error && (
        <Row label="错误">
          <p className="kb-caption" style={{ margin: 0, color: 'var(--kb-err)' }}>{card.error}</p>
        </Row>
      )}

      {card.status === 'running' && (
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="kb-btn kb-btn--ghost kb-btn--sm"
            onClick={handleCancel}
            disabled={!card.jobId}
          >
            <Square size={12} /> 停止生成
          </button>
          {notice && <span className="kb-caption">{notice}</span>}
        </div>
      )}

      {card.status !== 'running' && notice && (
        <p className="kb-caption" style={{ marginTop: 8 }}>{notice}</p>
      )}

      {fileUrl && (
        <a
          href={fileUrl}
          target="_blank"
          rel="noreferrer"
          className="kb-btn kb-btn--tonal kb-btn--sm"
          style={{ marginTop: 12, textDecoration: 'none', display: 'inline-flex' }}
        >
          <ExternalLink size={13} /> 打开产物
        </a>
      )}
    </div>
  );
};

export default CardInspector;
