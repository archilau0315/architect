/**
 * 工作区（P0 最小画布替身）
 * 职责：用统一任务协议跑通"对话"和"生图"，产出以卡片形式堆叠。
 * P1 会把这些卡片迁移到 tldraw 无限画布，此处保持数据可序列化。
 */
import React, { useState } from 'react';
import {
  StudioJob,
  StudioModel,
  createJob,
  getJob,
  openJobStream
} from '../api/studioClient';

export interface WorkspaceCard {
  id: string;
  kind: 'chat' | 'image';
  prompt: string;
  status: 'running' | 'succeeded' | 'failed';
  text?: string;
  images?: Array<{ url?: string | null; b64?: string | null }>;
  error?: string;
}

interface Props {
  providerKey: string;
  providerName: string;
  model: StudioModel | null;
  cards: WorkspaceCard[];
  onCardsChange: (cards: WorkspaceCard[]) => void;
  onNeedLogin: () => void;
}

const uid = () => `card_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

const WorkspacePanel: React.FC<Props> = ({
  providerKey,
  providerName,
  model,
  cards,
  onCardsChange,
  onNeedLogin
}) => {
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);

  const canChat = Boolean(model?.capabilities.includes('chat'));
  const canImage = Boolean(model?.capabilities.includes('image'));

  const updateCard = (id: string, patch: Partial<WorkspaceCard>) => {
    onCardsChange(cards.map((card) => (card.id === id ? { ...card, ...patch } : card)));
  };

  const applyJobResult = (cardId: string, job: Partial<StudioJob>) => {
    if (job.status === 'failed' || job.error) {
      updateCard(cardId, { status: 'failed', error: job.error?.message || '生成失败' });
      return;
    }
    if (job.status === 'succeeded' && job.output) {
      updateCard(cardId, {
        status: 'succeeded',
        text: job.output.text,
        images: job.output.images
      });
    }
  };

  const sendChat = async () => {
    const text = prompt.trim();
    if (!text || !model) return;
    const cardId = uid();
    onCardsChange([{ id: cardId, kind: 'chat', prompt: text, status: 'running' }, ...cards]);
    setPrompt('');
    setSending(true);
    try {
      const { jobId } = await createJob({
        type: 'chat',
        providerKey,
        model: model.id,
        input: { messages: [{ role: 'user', content: text }], temperature: 0.7, maxTokens: 2048 }
      });
      let finished = false;
      const stop = openJobStream(jobId, {
        onDone: (job) => { finished = true; applyJobResult(cardId, job); stop(); },
        onFailed: (job) => { finished = true; applyJobResult(cardId, job); stop(); }
      });
      // SSE 断开兜底：轮询一次最终状态
      setTimeout(async () => {
        if (finished) return;
        try {
          const job = await getJob(jobId);
          if (job.status === 'succeeded' || job.status === 'failed') applyJobResult(cardId, job);
        } catch { /* 忽略轮询失败 */ }
      }, 15000);
    } catch (err: any) {
      if (err?.code === 'UNAUTHORIZED') onNeedLogin();
      updateCard(cardId, { status: 'failed', error: err?.message || '任务创建失败' });
    } finally {
      setSending(false);
    }
  };

  const sendImage = async () => {
    const text = prompt.trim();
    if (!text || !model) return;
    const cardId = uid();
    onCardsChange([{ id: cardId, kind: 'image', prompt: text, status: 'running' }, ...cards]);
    setPrompt('');
    setSending(true);
    try {
      const { jobId } = await createJob({
        type: 'image',
        providerKey,
        model: model.id,
        input: { prompt: text, size: '1024x1024', n: 1 }
      });
      const stop = openJobStream(jobId, {
        onDone: (job) => { applyJobResult(cardId, job); stop(); },
        onFailed: (job) => { applyJobResult(cardId, job); stop(); }
      });
    } catch (err: any) {
      if (err?.code === 'UNAUTHORIZED') onNeedLogin();
      updateCard(cardId, { status: 'failed', error: err?.message || '任务创建失败' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="text-sm text-zinc-300">
          当前模型：<span className="text-zinc-100">{model?.label || '未选择'}</span>
          <span className="ml-2 text-[11px] text-zinc-500">{providerName}</span>
        </div>
        <span className="text-[11px] text-zinc-500">P0 工作区 · 卡片可序列化，P1 迁入无限画布</span>
      </div>

      {/* 输入区 */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          placeholder="输入需求：方案讨论用对话模型，画面生成用生图模型…"
          className="w-full resize-none rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 outline-none focus:border-blue-500"
        />
        <div className="mt-2 flex items-center gap-2">
          <button
            onClick={sendChat}
            disabled={sending || !canChat || !prompt.trim()}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
          >
            对话生成
          </button>
          <button
            onClick={sendImage}
            disabled={sending || !canImage || !prompt.trim()}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500 disabled:opacity-40"
          >
            生成图片
          </button>
          <span className="ml-auto text-[11px] text-zinc-500">
            {canChat || canImage ? '仅使用你自备的 Key' : '当前模型不支持所选能力'}
          </span>
        </div>
      </div>

      {/* 卡片流 */}
      <div className="min-h-0 flex-1 space-y-2 overflow-auto pr-1">
        {cards.length === 0 && (
          <div className="rounded-lg border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
            还没有内容。配置密钥后，输入一句话试试。
          </div>
        )}
        {cards.map((card) => (
          <div key={card.id} className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <span className="rounded bg-zinc-800 px-1.5 py-0.5">{card.kind === 'chat' ? '对话' : '图片'}</span>
              <span className={
                card.status === 'running' ? 'text-blue-400' : card.status === 'failed' ? 'text-red-400' : 'text-emerald-400'
              }>
                {card.status === 'running' ? '生成中…' : card.status === 'failed' ? '失败' : '完成'}
              </span>
            </div>
            <div className="mt-2 whitespace-pre-wrap text-xs text-zinc-400">要求：{card.prompt}</div>
            {card.error && <div className="mt-2 text-xs text-red-400">{card.error}</div>}
            {card.text && (
              <div className="mt-2 whitespace-pre-wrap rounded-md bg-zinc-950/60 p-2 text-sm text-zinc-200">
                {card.text}
              </div>
            )}
            {card.images && card.images.length > 0 && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                {card.images.map((image, index) => (
                  <img
                    key={index}
                    src={image.url || (image.b64 ? `data:image/png;base64,${image.b64}` : '')}
                    alt="生成结果"
                    className="w-full rounded-md border border-zinc-800"
                  />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default WorkspacePanel;
