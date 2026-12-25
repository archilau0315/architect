import React, { useEffect, useState } from 'react';
import { ChevronUp, FolderPlus, HardDrive } from 'lucide-react';
import Button from '../../ui/Button';
import Dialog from '../../ui/Dialog';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
import { ProjectBrowse, browseProjectDirs, mkdirProjectDir } from '../api/studioClient';

interface Props {
  open: boolean;
  initialPath?: string | null;
  onClose: () => void;
  onSelect: (dirPath: string) => void;
  onNotify?: (msg: string) => void;
}

/** 弹窗内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '选择项目文件夹',
    cancel: '取消',
    confirm: '选择此文件夹',
    pathPlaceholder: '输入或粘贴本地路径，例如 D:\\项目\\湖畔民宿',
    go: '前往',
    up: '上一级',
    newFolder: '新建文件夹',
    folderNamePlaceholder: '新文件夹名称',
    create: '创建',
    enter: '进入 ›',
    loading: '读取中…',
    empty: '没有子文件夹',
    loadFailed: '目录读取失败',
    folderCreated: '文件夹已创建',
    mkdirFailed: '新建文件夹失败',
    restartHint: '如果刚更新代码，请用「启动.bat」重启后端后再试。'
  },
  en: {
    title: 'Select project folder',
    cancel: 'Cancel',
    confirm: 'Use this folder',
    pathPlaceholder: 'Enter or paste a local path, e.g. D:\\Projects\\lakeside-inn',
    go: 'Go',
    up: 'Up',
    newFolder: 'New folder',
    folderNamePlaceholder: 'New folder name',
    create: 'Create',
    enter: 'Open ›',
    loading: 'Loading…',
    empty: 'No subfolders',
    loadFailed: 'Could not read the folder',
    folderCreated: 'Folder created',
    mkdirFailed: 'Could not create the folder',
    restartHint: 'If you just updated the code, restart the backend and try again.'
  }
};

/** 本地文件夹选择：盘符 + 逐级进入 + 新建文件夹，单层弹窗 */
const ProjectFolderDialog: React.FC<Props> = ({ open, initialPath, onClose, onSelect, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [data, setData] = useState<ProjectBrowse | null>(null);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [folderMode, setFolderMode] = useState(false);
  const [newFolder, setNewFolder] = useState('');

  const go = async (dirPath?: string | null) => {
    setLoading(true);
    setError('');
    try {
      const result = await browseProjectDirs(dirPath || initialPath || null);
      setData(result);
      setInput(result.path || '');
    } catch (err: any) {
      setError(err?.message || s.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setFolderMode(false);
    setNewFolder('');
    go(initialPath || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPath]);

  const createFolder = async () => {
    if (!data?.path || !newFolder.trim()) return;
    try {
      const result = await mkdirProjectDir(data.path, newFolder.trim());
      setFolderMode(false);
      setNewFolder('');
      onNotify?.(s.folderCreated);
      await go(result.path);
    } catch (err: any) {
      setError(err?.message || s.mkdirFailed);
    }
  };

  return (
    <Dialog
      open={open}
      title={s.title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{s.cancel}</Button>
          <Button onClick={() => data?.path && onSelect(data.path)} disabled={!data?.path}>{s.confirm}</Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <TextField
            className="flex-1"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') go(input.trim()); }}
            placeholder={s.pathPlaceholder}
          />
          <Button size="sm" variant="ghost" style={{ height: 30 }} onClick={() => go(input.trim())}>{s.go}</Button>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {(data?.roots || []).map((root) => (
            <button
              key={root}
              onClick={() => go(root)}
              className={`kb-chip${data?.path === root ? ' kb-chip--accent' : ''}`}
              style={{ height: 26, border: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <HardDrive size={11} /> {root}
            </button>
          ))}
          {data?.parent && (
            <Button size="sm" variant="ghost" style={{ height: 26 }} icon={<ChevronUp size={12} />} onClick={() => go(data.parent)}>
              {s.up}
            </Button>
          )}
          <Button size="sm" variant="ghost" style={{ height: 26 }} icon={<FolderPlus size={12} />} onClick={() => { setFolderMode(true); setNewFolder(''); }}>
            {s.newFolder}
          </Button>
        </div>

        {folderMode && (
          <div style={{ display: 'flex', gap: 8 }}>
            <TextField
              className="flex-1"
              autoFocus
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') createFolder(); }}
              placeholder={s.folderNamePlaceholder}
            />
            <Button size="sm" style={{ height: 30 }} onClick={createFolder} disabled={!newFolder.trim()}>{s.create}</Button>
            <Button size="sm" variant="ghost" style={{ height: 30 }} onClick={() => setFolderMode(false)}>{s.cancel}</Button>
          </div>
        )}

        {error && (
          <div className="notice notice--warn" style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            <span>{error}</span>
            {/404|失败|未找到/.test(error) && (
              <span className="kb-caption">{s.restartHint}</span>
            )}
          </div>
        )}

        <div style={{ maxHeight: 300, overflow: 'auto', border: '1px solid var(--kb-line)', borderRadius: 8 }}>
          {loading && <div className="kb-caption" style={{ padding: 12 }}>{s.loading}</div>}
          {!loading && (data?.dirs?.length || 0) === 0 && (
            <div className="kb-caption" style={{ padding: 12 }}>{s.empty}</div>
          )}
          {!loading && (data?.dirs || []).map((dir) => (
            <button
              key={dir.path}
              onClick={() => go(dir.path)}
              className="kb-row"
              style={{ width: '100%', border: 0, borderRadius: 0, borderBottom: '1px solid var(--kb-line)', padding: '9px 12px', justifyContent: 'space-between' }}
            >
              <span className="kb-body" style={{ fontSize: 13 }}>{dir.name}</span>
              <span className="kb-caption">{s.enter}</span>
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
};

export default ProjectFolderDialog;
