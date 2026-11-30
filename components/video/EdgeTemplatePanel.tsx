import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { createEdgeTemplate } from '../../services/videoExportService';
import type { EdgeTemplateId, ExportEdge } from '../../services/videoExportService';

/**
 * 片头/片尾模板生成（P1-2）
 * 三款内置标题卡，服务端生成 3 秒视频；成功后交给导出弹窗作为片头或片尾。
 */

const TEMPLATE_OPTIONS: { id: EdgeTemplateId; label: string }[] = [
  { id: 'gold', label: '黑金 / Gold' },
  { id: 'blue', label: '商务蓝 / Blue' },
  { id: 'paper', label: '米白 / Paper' }
];

const chipClass = (active: boolean) =>
  `px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
    active
      ? 'bg-blue-500/20 text-blue-200 border-blue-400/40'
      : 'bg-white/[0.04] text-white/60 border-white/10 hover:bg-white/[0.08]'
  }`;

interface EdgeTemplatePanelProps {
  kind: 'intro' | 'outro';
  onKindChange: (kind: 'intro' | 'outro') => void;
  onGenerated: (kind: 'intro' | 'outro', edge: ExportEdge) => void;
  onClose: () => void;
}

export const EdgeTemplatePanel: React.FC<EdgeTemplatePanelProps> = ({ kind, onKindChange, onGenerated, onClose }) => {
  const [template, setTemplate] = useState<EdgeTemplateId>('gold');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async () => {
    const text = title.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      const edge = await createEdgeTemplate({
        template,
        title: text,
        subtitle: subtitle.trim() || undefined
      });
      onGenerated(kind, edge);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 p-2 rounded-xl bg-white/[0.03] border border-white/[0.06]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] text-white/40">用模板生成 / Use a template</p>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="text-[10px] text-white/40 hover:text-white/70 px-1 disabled:opacity-40"
        >
          收起 / Close
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        {(['intro', 'outro'] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => onKindChange(item)}
            disabled={busy}
            className={chipClass(kind === item)}
          >
            {item === 'intro' ? '片头 / Intro' : '片尾 / Outro'}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TEMPLATE_OPTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTemplate(item.id)}
            disabled={busy}
            className={chipClass(template === item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={20}
        disabled={busy}
        placeholder="主标题（必填，≤20 字）/ Title"
        className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[11px] text-white/80 placeholder-white/25 outline-none focus:border-blue-500/40"
      />
      <input
        value={subtitle}
        onChange={(e) => setSubtitle(e.target.value)}
        maxLength={30}
        disabled={busy}
        placeholder="副标题（可选，≤30 字）/ Subtitle"
        className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[11px] text-white/80 placeholder-white/25 outline-none focus:border-blue-500/40"
      />

      <p className="text-[9px] text-white/30 leading-relaxed">
        固定 3 秒 · 1280×720 · 生成后 24 小时内可用 / 3s · 1280×720 · valid for 24h
      </p>

      <button
        type="button"
        onClick={() => { void handleGenerate(); }}
        disabled={busy || !title.trim()}
        className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-blue-500/20 text-blue-200 hover:bg-blue-500/30 border border-blue-400/30 disabled:opacity-40"
      >
        {busy && <Loader2 size={11} className="animate-spin" />}
        {busy ? '生成中… / Generating' : '生成并添加 / Generate'}
      </button>

      {error && <p className="text-[10px] text-amber-300/90 break-words">{error}</p>}
    </div>
  );
};

export default EdgeTemplatePanel;
