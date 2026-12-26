/**
 * 本地素材库：指向硬盘目录，不复制文件；勾选后按需压缩上传。
 * 仅在桌面客户端可见。
 */
import React, { useEffect, useState } from 'react';
import { FolderPlus, FolderOpen, RefreshCw, Trash2, Upload } from 'lucide-react';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import IconButton from '../ui/IconButton';
import { LocalFile, desktop, previewUrl, readAsFile } from './bridge';
import { LocalLibrary, buildLibrary, loadLibraries, removeLibrary, saveLibrary } from './localSources';
import { compressImage } from '../studio/utils/imageCompress';
import { uploadKnowledgeImages } from '../studio/api/studioClient';

type Props = {
  open: boolean;
  projectId: number | null;
  zh?: boolean;
  onClose: () => void;
  onNotify?: (message: string) => void;
  onDone?: () => void;
};

export default function LocalSourceDialog({ open, projectId, zh = true, onClose, onNotify, onDone }: Props) {
  const [libs, setLibs] = useState<LocalLibrary[]>([]);
  const [active, setActive] = useState<string>('');
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      const list = loadLibraries();
      setLibs(list);
      setActive(list[0]?.root || '');
      setPicked({});
      setError('');
      setNote('');
    }
  }, [open]);

  const current = libs.find((item) => item.root === active) || null;
  const pickedFiles = current ? current.files.filter((f) => picked[f.path]) : [];

  const addLibrary = async () => {
    const api = desktop();
    if (!api) return;
    setBusy(true);
    setError('');
    try {
      const root = await api.pickDirectory();
      if (!root) return;
      setNote(zh ? '正在扫描目录…' : 'Scanning…');
      const result = await api.scanDirectory(root, 2000);
      const lib = buildLibrary(root, result.files, result.truncated);
      setLibs(saveLibrary(lib));
      setActive(lib.root);
      setPicked({});
      setNote('');
      onNotify?.(zh
        ? `已添加「${lib.name}」，共 ${lib.imageCount} 张图片（文件未复制）`
        : `Added "${lib.name}", ${lib.imageCount} image(s) (nothing copied)`);
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const rescan = async (lib: LocalLibrary) => {
    const api = desktop();
    if (!api) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.scanDirectory(lib.root, 2000);
      const next = buildLibrary(lib.root, result.files, result.truncated);
      setLibs(saveLibrary(next));
      setActive(next.root);
      onNotify?.(zh
        ? `已刷新「${next.name}」，共 ${next.imageCount} 张图片`
        : `Refreshed "${next.name}", ${next.imageCount} image(s)`);
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const forget = async (lib: LocalLibrary) => {
    const api = desktop();
    if (api) await api.forgetRoot(lib.root).catch(() => undefined);
    const next = removeLibrary(lib.root);
    setLibs(next);
    setActive(next[0]?.root || '');
    setPicked({});
  };

  const toggle = (path: string) => setPicked((prev) => ({ ...prev, [path]: !prev[path] }));

  const uploadPicked = async () => {
    if (pickedFiles.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const files: File[] = [];
      for (let i = 0; i < pickedFiles.length; i += 1) {
        setNote(zh ? `正在读取 ${i + 1}/${pickedFiles.length}…` : `Reading ${i + 1}/${pickedFiles.length}…`);
        files.push(await compressImage(await readAsFile(pickedFiles[i] as LocalFile)));
      }
      setNote(zh ? '正在上传…' : 'Uploading…');
      await uploadKnowledgeImages(files, projectId);
      setNote('');
      setPicked({});
      onNotify?.(zh ? `已上传 ${files.length} 张参考图` : `Uploaded ${files.length} image(s)`);
      onDone?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || String(err));
      setNote('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} title={zh ? '本地素材库' : 'Local libraries'} onClose={() => { if (!busy) onClose(); }}>
      <div style={{ display: 'grid', gap: 12 }}>
        <p className="kb-caption" style={{ margin: 0 }}>
          {zh
            ? '直接指向硬盘目录，文件留在原处不复制。勾选需要的图，上传时自动压缩（长边 1600、WebP）。'
            : 'Points at a folder on disk; nothing is copied. Selected images are compressed (max edge 1600, WebP) before upload.'}
        </p>
        <Button icon={<FolderPlus size={14} />} loading={busy} onClick={addLibrary}>
          {zh ? '添加本地目录' : 'Add local folder'}
        </Button>

        {libs.length > 0 && (
          <div style={{ display: 'grid', gap: 6 }}>
            {libs.map((lib) => (
              <div
                key={lib.root}
                onClick={() => { setActive(lib.root); setPicked({}); }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
                  border: lib.root === active ? '1px solid var(--kb-accent)' : '1px solid var(--kb-line)',
                  background: lib.root === active ? 'var(--kb-accent-soft)' : 'transparent'
                }}
              >
                <FolderOpen size={14} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13 }}>{lib.name}</div>
                  <div className="kb-caption" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {lib.root}
                  </div>
                </div>
                <span className="kb-caption">{lib.imageCount} {zh ? '图' : 'img'}</span>
                <IconButton label={zh ? '重新扫描' : 'Rescan'} onClick={(e) => { e.stopPropagation(); rescan(lib); }}>
                  <RefreshCw size={13} />
                </IconButton>
                <IconButton label={zh ? '移除' : 'Remove'} onClick={(e) => { e.stopPropagation(); forget(lib); }}>
                  <Trash2 size={13} />
                </IconButton>
              </div>
            ))}
          </div>
        )}

        {current && (
          <div style={{ display: 'grid', gap: 8, maxHeight: 320, overflow: 'auto' }}>
            {current.files.length === 0 && (
              <span className="kb-caption">{zh ? '这个目录里没有图片' : 'No images in this folder'}</span>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8 }}>
              {current.files.map((file) => (
                <div
                  key={file.path}
                  onClick={() => toggle(file.path)}
                  title={file.name}
                  style={{
                    position: 'relative', cursor: 'pointer', borderRadius: 8, overflow: 'hidden',
                    border: picked[file.path] ? '2px solid var(--kb-accent)' : '1px solid var(--kb-line)'
                  }}
                >
                  <img src={previewUrl(file.path)} alt={file.name} style={{ width: '100%', height: 72, objectFit: 'cover', display: 'block' }} />
                  <div className="kb-caption" style={{ padding: '2px 4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {file.name.replace(/\.[^.]+$/, '')}
                  </div>
                </div>
              ))}
            </div>
            {current.truncated && (
              <span className="kb-caption">{zh ? '目录文件过多，仅列出前 2000 个' : 'Too many files; showing first 2000'}</span>
            )}
          </div>
        )}

        {note && <div className="notice"><span>{note}</span></div>}
        {error && <div className="notice" style={{ color: 'var(--kb-err)' }}><span>{error}</span></div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{zh ? '关闭' : 'Close'}</Button>
          <Button icon={<Upload size={14} />} loading={busy} disabled={pickedFiles.length === 0} onClick={uploadPicked}>
            {zh ? `上传选中（${pickedFiles.length}）` : `Upload selected (${pickedFiles.length})`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
