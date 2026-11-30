import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link2, Unlink, Trash2, ImagePlus, Loader2, RefreshCw, Upload } from 'lucide-react';
import {
  listAssets, createAsset, deleteAsset,
  linkAsset, unlinkAsset, listSceneAssets, uploadAssetImage
} from '../services/videoWorkbenchApi.ts';
import type { VideoAsset } from '../services/videoWorkbenchApi.ts';

/**
 * 右侧「可复用资产」栏（P1-B）
 * 展示资产库，支持按 URL 登记、关联到当前分镜、取消关联与软删除。
 */

interface AssetPanelProps {
  projectId?: number | null;
  sceneId?: number | null;
}

export const AssetPanel: React.FC<AssetPanelProps> = ({ projectId = null, sceneId = null }) => {
  const [assets, setAssets] = useState<VideoAsset[]>([]);
  const [sceneAssets, setSceneAssets] = useState<VideoAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const reloadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listAssets({ projectId });
      setAssets(list);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { reloadAssets(); }, [reloadAssets]);

  useEffect(() => {
    let cancelled = false;
    if (!sceneId) {
      setSceneAssets([]);
      return;
    }
    listSceneAssets(sceneId).then((list) => { if (!cancelled) setSceneAssets(list); });
    return () => { cancelled = true; };
  }, [sceneId]);

  const linkedIds = new Set(sceneAssets.map((a) => a.assetId));

  const handleRegister = async () => {
    const assetName = name.trim();
    const storageRef = url.trim();
    if (!assetName || !storageRef || busy) return;
    setBusy(true);
    setError(null);
    try {
      const asset = await createAsset({
        name: assetName,
        storageRef,
        projectId: projectId ?? null,
        assetType: 'reference_image',
        source: 'manual'
      });
      setAssets((prev) => [asset, ...prev]);
      setName('');
      setUrl('');
      setShowForm(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploading) return;
    if (!file.type.startsWith('image/')) { setError('仅支持图片文件 / Images only'); return; }
    if (file.size > 10 * 1024 * 1024) { setError('图片不能超过 10MB / Max 10MB'); return; }
    setUploading(true);
    setError(null);
    try {
      const storageRef = await uploadAssetImage(file);
      const asset = await createAsset({
        name: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'asset',
        storageRef,
        projectId: projectId ?? null,
        assetType: 'reference_image',
        mimeType: file.type,
        sizeBytes: file.size,
        source: 'upload'
      });
      setAssets((prev) => [asset, ...prev]);
      if (sceneId) {
        await linkAsset(asset.assetId, sceneId);
        setSceneAssets(await listSceneAssets(sceneId));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleLink = async (assetId: number) => {
    if (!sceneId || busy) return;
    setBusy(true);
    try {
      await linkAsset(assetId, sceneId);
      const list = await listSceneAssets(sceneId);
      setSceneAssets(list);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async (assetId: number) => {
    if (!sceneId || busy) return;
    setBusy(true);
    try {
      await unlinkAsset(assetId, sceneId);
      setSceneAssets((prev) => prev.filter((a) => a.assetId !== assetId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (assetId: number) => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteAsset(assetId);
      setAssets((prev) => prev.filter((a) => a.assetId !== assetId));
      setSceneAssets((prev) => prev.filter((a) => a.assetId !== assetId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white/[0.03] rounded-2xl border border-white/[0.06] p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold text-white/45 uppercase tracking-widest">资产 / Assets</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={reloadAssets}
            className="w-6 h-6 flex items-center justify-center rounded-lg text-white/30 hover:text-blue-400 hover:bg-blue-500/10 transition-all"
            title="刷新 / Refresh"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="w-6 h-6 flex items-center justify-center rounded-lg text-white/30 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-40"
            title="上传图片 / Upload"
          >
            {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={13} />}
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="w-6 h-6 flex items-center justify-center rounded-lg text-white/30 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all"
            title="登记资产 / Register"
          >
            <ImagePlus size={13} />
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleUpload}
      />

      {showForm && (
        <div className="space-y-1.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="资产名称 / Name"
            className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[11px] text-white/80 placeholder-white/25 outline-none focus:border-blue-500/40"
          />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="图片地址 / Image URL"
            className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[11px] text-white/80 placeholder-white/25 outline-none focus:border-blue-500/40"
          />
          <button
            type="button"
            onClick={handleRegister}
            disabled={busy || !name.trim() || !url.trim()}
            className="w-full py-1.5 rounded-lg text-[10px] font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 hover:bg-emerald-500/20 disabled:opacity-40"
          >
            登记 / Register
          </button>
        </div>
      )}

      {!sceneId && (
        <p className="text-[10px] text-white/25 leading-relaxed py-1">
          先选择一个分镜，才能关联资产<br />Select a scene to link assets
        </p>
      )}

      {sceneId && sceneAssets.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[9px] text-white/30 uppercase tracking-widest">已关联 / Linked</p>
          {sceneAssets.map((asset) => (
            <div key={`linked-${asset.assetId}`} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-emerald-500/8 border border-emerald-500/20">
              <Link2 size={11} className="text-emerald-400/80 shrink-0" />
              <span className="flex-1 min-w-0 truncate text-[11px] text-white/70">{asset.name}</span>
              <button
                type="button"
                onClick={() => handleUnlink(asset.assetId)}
                className="p-0.5 text-white/25 hover:text-amber-400"
                title="取消关联"
              >
                <Unlink size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-1.5 max-h-[42vh] overflow-y-auto pr-0.5">
        {loading && (
          <div className="py-6 flex items-center justify-center text-white/25"><Loader2 size={14} className="animate-spin" /></div>
        )}
        {!loading && assets.length === 0 && (
          <div className="py-6 text-center text-[10px] text-white/25 leading-relaxed">
            资产库为空<br />No assets yet
          </div>
        )}
        {!loading && assets.map((asset) => {
          const linked = linkedIds.has(asset.assetId);
          return (
            <div key={asset.assetId} className="group flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-white/[0.02] border border-white/[0.05]">
              <span className="w-5 h-5 shrink-0 rounded bg-white/[0.06] overflow-hidden">
                {asset.storageRef?.startsWith('http') && (
                  <img src={asset.storageRef} alt="" className="w-full h-full object-cover" loading="lazy" />
                )}
              </span>
              <span className="flex-1 min-w-0 truncate text-[11px] text-white/60">{asset.name}</span>
              {sceneId && (
                <button
                  type="button"
                  onClick={() => (linked ? handleUnlink(asset.assetId) : handleLink(asset.assetId))}
                  className={`p-0.5 transition-colors ${linked ? 'text-emerald-400' : 'text-white/25 hover:text-emerald-400'}`}
                  title={linked ? '取消关联' : '关联到分镜'}
                >
                  <Link2 size={11} />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDelete(asset.assetId)}
                className="p-0.5 text-white/20 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all"
                title="删除"
              >
                <Trash2 size={11} />
              </button>
            </div>
          );
        })}
      </div>

      {error && <p className="text-[10px] text-amber-400/60 leading-relaxed">{error}</p>}
    </div>
  );
};

export default AssetPanel;
