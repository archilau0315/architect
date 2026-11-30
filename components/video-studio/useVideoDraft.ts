/**
 * 视频工作室草稿（P2）
 * 记住上次的提示词、模式与参数，避免每次进入重新选择。
 */
import { useCallback, useEffect, useState } from 'react';
import { MAGIC_SCHOOL_MODELS } from '../../config/models.registry.ts';

export type StudioMode = 'text' | 'keyframe';

export interface StudioDraft {
  prompt: string;
  mode: StudioMode;
  aspectRatio: string;
  seconds: number;
  model: string;
  firstFrame: string;
  lastFrame: string;
}

const DRAFT_KEY = 'magic-school-studio-draft-v1';

export const DEFAULT_DRAFT: StudioDraft = {
  prompt: '',
  mode: 'text',
  aspectRatio: MAGIC_SCHOOL_MODELS.video.aspectRatios?.[0] || '16:9',
  seconds: MAGIC_SCHOOL_MODELS.video.seconds?.[1] || 5,
  model: MAGIC_SCHOOL_MODELS.video.model,
  firstFrame: '',
  lastFrame: '',
};

function loadDraft(): StudioDraft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return DEFAULT_DRAFT;
    const parsed = JSON.parse(raw) as Partial<StudioDraft>;
    const seconds = Number(parsed.seconds);
    const ratios = MAGIC_SCHOOL_MODELS.video.aspectRatios || [];
    return {
      prompt: typeof parsed.prompt === 'string' ? parsed.prompt : '',
      mode: parsed.mode === 'keyframe' ? 'keyframe' : 'text',
      aspectRatio: ratios.includes(String(parsed.aspectRatio)) ? String(parsed.aspectRatio) : DEFAULT_DRAFT.aspectRatio,
      seconds: (MAGIC_SCHOOL_MODELS.video.seconds || []).includes(seconds) ? seconds : DEFAULT_DRAFT.seconds,
      model: MAGIC_SCHOOL_MODELS.video.model,
      firstFrame: typeof parsed.firstFrame === 'string' ? parsed.firstFrame : '',
      lastFrame: typeof parsed.lastFrame === 'string' ? parsed.lastFrame : '',
    };
  } catch {
    return DEFAULT_DRAFT;
  }
}

export function useVideoDraft() {
  const [draft, setDraft] = useState<StudioDraft>(loadDraft);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* 存储不可用时静默降级 */
    }
  }, [draft]);

  const patchDraft = useCallback((patch: Partial<StudioDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetFrames = useCallback(() => {
    setDraft((prev) => ({ ...prev, firstFrame: '', lastFrame: '' }));
  }, []);

  return { draft, patchDraft, resetFrames };
}
