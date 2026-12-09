/**
 * 无限画布容器（P1）
 * 职责：tldraw 画布 + 卡片创建入口 + 画布快照保存。
 * 连线/选中其他卡片即作为本次生成的参考输入。
 */
import React, { useCallback, useRef, useState } from 'react';
import { Tldraw, Editor, createShapeId } from 'tldraw';
import 'tldraw/tldraw.css';
import { StudioModel, saveDocument } from '../api/studioClient';
import { StudioCardShapeUtil } from '../cards/StudioCardShape';
import { CARD_LABELS, CARD_SIZES, StudioCardKind, createCardProps } from '../cards/types';
import { collectLinkedInput, runCardJob } from './cardJobs';

const KINDS: StudioCardKind[] = ['chat', 'image', 'video', 'ppt', 'html'];
const DOC_KEY = 'studio-last-document-id';

interface Props {
  providerKey: string;
  model: StudioModel | null;
  initialDoc: { id: number | null; snapshot: any } | null;
  onNeedLogin: () => void;
}

const capabilityOf = (kind: StudioCardKind) =>
  kind === 'image' ? 'image' : kind === 'video' ? 'video' : 'chat';

const StudioCanvas: React.FC<Props> = ({ providerKey, model, initialDoc, onNeedLogin }) => {
  const editorRef = useRef<Editor | null>(null);
  const [ready, setReady] = useState(false);
  const [docId, setDocId] = useState<number | null>(initialDoc?.id ?? null);
  const [prompt, setPrompt] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const handleMount = useCallback(
    (editor: Editor) => {
      editorRef.current = editor;
      const snapshot = initialDoc?.snapshot;
      if (snapshot?.version === 2 && snapshot.editor) {
        try {
          editor.loadSnapshot(snapshot.editor);
        } catch {
          setStatus('旧画布快照读取失败，已新建空白画布');
        }
      }
      setReady(true);
    },
    [initialDoc]
  );

  const createCard = (kind: StudioCardKind) => {
    const editor = editorRef.current;
    if (!editor) return;
    const text = prompt.trim();
    if (!text) return setStatus('请先输入需求');
    if (!model) return setStatus('请先在左侧模型市场选择模型');
    if (!model.capabilities.includes(capabilityOf(kind) as never)) {
      return setStatus(`当前模型不支持${CARD_LABELS[kind]}所需能力，请切换模型`);
    }

    const size = CARD_SIZES[kind];
    const center = editor.getViewportPageBounds().center;
    const id = createShapeId();
    editor.createShape({
      id,
      type: 'studio-card',
      x: center.x - size.w / 2,
      y: center.y - size.h / 2,
      props: createCardProps(kind, text)
    });

    const linked = collectLinkedInput(editor, id);
    editor.select(id);
    setPrompt('');
    setStatus(`已创建${CARD_LABELS[kind]}卡片，正在生成…`);

    runCardJob({ editor, shapeId: id, kind, prompt: text, providerKey, model, linked })
      .then(() => setStatus(`${CARD_LABELS[kind]}任务已结束`))
      .catch((err) => setStatus(err?.message || '任务执行失败'));
  };

  const handleSave = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    setSaving(true);
    setStatus('保存中…');
    try {
      const result = await saveDocument({
        id: docId || undefined,
        title: `画布 ${new Date().toLocaleString('zh-CN')}`,
        snapshot: { version: 2, editor: editor.getSnapshot() }
      });
      setDocId(result.id);
      localStorage.setItem(DOC_KEY, String(result.id));
      setStatus('画布已保存');
    } catch (err: any) {
      if (err?.code === 'UNAUTHORIZED') onNeedLogin();
      setStatus(err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg border border-zinc-800">
      <Tldraw shapeUtils={[StudioCardShapeUtil]} onMount={handleMount} />

      {/* 底部创作条 */}
      <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 w-[680px] max-w-[94%] -translate-x-1/2">
        <div className="pointer-events-auto rounded-xl border border-zinc-700 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur">
          <div className="mb-2 flex items-center gap-2 text-[11px] text-zinc-400">
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-300">
              {model?.label || '未选择模型'}
            </span>
            <span className="truncate">{status || '选中其他卡片（或连线）可作为本次生成的参考输入'}</span>
            <button
              onClick={handleSave}
              disabled={saving || !ready}
              className="ml-auto rounded border border-zinc-700 px-2 py-1 text-zinc-300 hover:border-zinc-500 disabled:opacity-40"
            >
              保存画布
            </button>
          </div>

          <textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={2}
            placeholder="描述你要的内容，例如：为湖畔民宿做一套方案汇报…"
            className="w-full resize-none rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500"
          />

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {KINDS.map((kind) => (
              <button
                key={kind}
                onClick={() => createCard(kind)}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
              >
                {CARD_LABELS[kind]}
              </button>
            ))}
            <span className="ml-auto text-[11px] text-zinc-500">
              全程使用你自备的 Key
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudioCanvas;
