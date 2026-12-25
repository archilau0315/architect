/**
 * 画布图片节点重跑：共用单节点/批量操作
 */
import { Editor, TLShapeId } from 'tldraw';
import { generateMedia } from '../api/studioClient';
import { collectLinkedInput } from './cardJobs';
import { StudioCardProps } from '../cards/types';
import { currentLang } from '../ui/theme';

const MEDIA_OPS = ['text-to-image', 'sketch-to-render', 'line-art-color', 'masterplan-color', 'masterplan-birdseye', 'photo-renovation', 'upscale'];

const TEXT = {
  zh: { genFailed: '生成失败' },
  en: { genFailed: 'Generation failed' }
};

export async function rerunImageShape(editor: Editor, shapeId: TLShapeId, projectId?: number | null): Promise<boolean> {
  const s = TEXT[currentLang() === 'zh' ? 'zh' : 'en'];
  const shape = editor.getShape(shapeId);
  if (!shape || shape.type !== 'studio-card') return false;
  const props = shape.props as unknown as StudioCardProps;
  const linked = collectLinkedInput(editor, shapeId);
  editor.updateShape({ id: shapeId, type: 'studio-card', props: { status: 'running', error: '', jobId: '' } } as any);
  try {
    const opCandidate = String(props.title || '').split(' · ')[0];
    const operation = MEDIA_OPS.includes(opCandidate) ? opCandidate : 'text-to-image';
    const result = await generateMedia({
      operation,
      prompt: props.prompt || props.title,
      referenceUrl: linked.imageUrl || undefined,
      size: '512x384',
      n: 1,
      projectId: projectId || undefined
    });
    editor.updateShape({
      id: shapeId,
      type: 'studio-card',
      props: {
        status: 'succeeded',
        imagesJson: JSON.stringify((result.urls || []).map((url) => ({ url }))),
        text: result.prompt || '',
        error: ''
      }
    } as any);
    return true;
  } catch (err: any) {
    editor.updateShape({ id: shapeId, type: 'studio-card', props: { status: 'failed', error: err?.message || s.genFailed } } as any);
    return false;
  }
}
