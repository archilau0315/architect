import { useEffect, useState } from 'react';

interface CanvasKeyboardOptions {
  onFit: () => void;
  onDeleteSelected: () => void;
  onClearSelection: () => void;
}

const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
};

/** 画布键盘手势：空格平移、0 适配、Esc 取消选中、Delete 删除选中 */
export const useCanvasKeyboard = ({ onFit, onDeleteSelected, onClearSelection }: CanvasKeyboardOptions) => {
  const [spaceHeld, setSpaceHeld] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      // 播放器剧场模式打开时不响应画布快捷键
      if (document.body.dataset.videoModal === '1') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setSpaceHeld(true);
      } else if (e.key === '0') {
        onFit();
      } else if (e.key === 'Escape') {
        onClearSelection();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDeleteSelected();
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    const handleBlur = () => setSpaceHeld(false);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [onFit, onDeleteSelected, onClearSelection]);

  return spaceHeld;
};

export default useCanvasKeyboard;
