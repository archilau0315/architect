import React, { useEffect, useState } from 'react';
import { ChevronUp, FolderPlus, HardDrive } from 'lucide-react';
import Button from '../../ui/Button';
import Dialog from '../../ui/Dialog';
import { ProjectBrowse, browseProjectDirs, mkdirProjectDir } from '../api/studioClient';

interface Props {
  open: boolean;
  initialPath?: string | null;
  onClose: () => void;
  onSelect: (dirPath: string) => void;
  onNotify?: (msg: string) => void;
}

/** 本地文件夹选择：盘符 + 逐级进入 + 新建文件夹，单层弹窗 */
const ProjectFolderDialog: React.FC<Props> = ({ open, initialPath, onClose, onSelect, onNotify }) => {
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
      setError(err?.message || '目录读取失败');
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
      onNotify?.('文件夹已创建');
      await go(result.path);
    } catch (err: any) {
      setError(err?.message || '新建文件夹失败');
    }
  };

  return (
    <Dialog
      open={open}
      title="选择项目文件夹"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button onClick={() => data?.path && onSelect(data.path)} disabled={!data?.path}>选择此文件夹</Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            className="kb-input"
            style={{ flex: 1 }}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') go(input.trim()); }}
            placeholder="输入或粘贴本地路径，例如 D:\项目\湖畔民宿"
          />
          <Button size="sm" variant="ghost" style={{ height: 30 }} onClick={() => go(input.trim())}>前往</Button>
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
              上一级
            </Button>
          )}
          <Button size="sm" variant="ghost" style={{ height: 26 }} icon={<FolderPlus size={12} />} onClick={() => { setFolderMode(true); setNewFolder(''); }}>
            新建文件夹
          </Button>
        </div>

        {folderMode && (
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="kb-input"
              style={{ flex: 1 }}
              autoFocus
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') createFolder(); }}
              placeholder="新文件夹名称"
            />
            <Button size="sm" style={{ height: 30 }} onClick={createFolder} disabled={!newFolder.trim()}>创建</Button>
            <Button size="sm" variant="ghost" style={{ height: 30 }} onClick={() => setFolderMode(false)}>取消</Button>
          </div>
        )}

        {error && (
          <div className="notice notice--warn" style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            <span>{error}</span>
            {/404|失败|未找到/.test(error) && (
              <span className="kb-caption">如果刚更新代码，请用「启动.bat」重启后端后再试。</span>
            )}
          </div>
        )}

        <div style={{ maxHeight: 300, overflow: 'auto', border: '1px solid var(--kb-line)', borderRadius: 8 }}>
          {loading && <div className="kb-caption" style={{ padding: 12 }}>读取中…</div>}
          {!loading && (data?.dirs?.length || 0) === 0 && (
            <div className="kb-caption" style={{ padding: 12 }}>没有子文件夹</div>
          )}
          {!loading && (data?.dirs || []).map((dir) => (
            <button
              key={dir.path}
              onClick={() => go(dir.path)}
              className="kb-row"
              style={{ width: '100%', border: 0, borderRadius: 0, borderBottom: '1px solid var(--kb-line)', padding: '9px 12px', justifyContent: 'space-between' }}
            >
              <span className="kb-body" style={{ fontSize: 13 }}>{dir.name}</span>
              <span className="kb-caption">进入 ›</span>
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
};

export default ProjectFolderDialog;
