import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import {
  AssetTag,
  TaggingAsset,
  addAssetTag,
  fetchAssetTags,
  fetchTaggingAssets,
  removeAssetTag,
  searchAssetsByTags
} from '../api/studioClient';

const GROUPS = [
  { key: 'style', label: '风格' }, { key: 'space', label: '空间' },
  { key: 'material', label: '材料' }, { key: 'scene', label: '场景' }
] as const;
type TagGroup = typeof GROUPS[number]['key'];

/** E-01 风格标签与案例标注（项目级） */
const StyleTagsPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const [assets, setAssets] = useState<TaggingAsset[]>([]);
  const [assetKey, setAssetKey] = useState('');
  const [tags, setTags] = useState<AssetTag[]>([]);
  const [tagGroup, setTagGroup] = useState<TagGroup>('style');
  const [tag, setTag] = useState('');
  const [license, setLicense] = useState('');
  const [note, setNote] = useState('');
  const [searchGroup, setSearchGroup] = useState<'' | TagGroup>('');
  const [searchTag, setSearchTag] = useState('');
  const [results, setResults] = useState<Array<{ asset: TaggingAsset; tags: AssetTag[] }>>([]);
  const [busy, setBusy] = useState(false);

  const selected = assets.find((a) => `${a.assetType}:${a.assetId}` === assetKey) || null;

  const loadAssets = async () => {
    try {
      const list = await fetchTaggingAssets(projectId);
      setAssets(list);
      if (list.length > 0 && !assetKey) setAssetKey(`${list[0].assetType}:${list[0].assetId}`);
    } catch (err: any) { onNotify?.(err?.message || '素材加载失败'); }
  };
  const loadTags = async (asset: TaggingAsset | null) => {
    if (!asset) { setTags([]); return; }
    try { setTags(await fetchAssetTags(asset.assetType, asset.assetId)); }
    catch (err: any) { onNotify?.(err?.message || '标签加载失败'); }
  };

  useEffect(() => { void loadAssets(); }, [projectId]);
  useEffect(() => { void loadTags(selected); }, [assetKey]);

  const add = async () => {
    if (!selected) { onNotify?.('请先选择素材'); return; }
    if (!tag.trim()) { onNotify?.('请填写标签'); return; }
    setBusy(true);
    try {
      await addAssetTag({ assetType: selected.assetType, assetId: selected.assetId, tagGroup, tag: tag.trim(), license: license.trim(), note: note.trim() });
      onNotify?.('标签已添加');
      setTag(''); setNote('');
      await loadTags(selected);
    } catch (err: any) { onNotify?.(err?.message || '添加标签失败'); }
    finally { setBusy(false); }
  };

  const remove = async (item: AssetTag) => {
    setBusy(true);
    try {
      await removeAssetTag(item.id);
      onNotify?.('标签已删除');
      await loadTags(selected);
      if (searchTag || searchGroup) setResults(await searchAssetsByTags({ tagGroup: searchGroup || null, tag: searchTag || null, projectId }));
    } catch (err: any) { onNotify?.(err?.message || '删除标签失败'); }
    finally { setBusy(false); }
  };

  const search = async () => {
    if (!searchTag.trim() && !searchGroup) { onNotify?.('请选择标签组或输入标签'); return; }
    setBusy(true);
    try { setResults(await searchAssetsByTags({ tagGroup: searchGroup || null, tag: searchTag.trim() || null, projectId })); }
    catch (err: any) { onNotify?.(err?.message || '检索失败'); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">风格标签与案例标注</span>
        <Chip>{assets.length} 个素材</Chip>
        <span className="kb-caption">人工标签（风格/空间/材料/场景）+ 来源许可，可检索</span>
      </div>

      {assets.length === 0 ? (
        <p className="kb-caption" style={{ margin: 0 }}>当前项目没有可标注的素材（需先生成/导入图片或项目素材）。</p>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="kb-input" aria-label="选择素材" style={{ height: 28, minWidth: 220, flex: 1 }} value={assetKey} onChange={(e) => setAssetKey(e.target.value)}>
              {assets.map((a) => (
                <option key={`${a.assetType}:${a.assetId}`} value={`${a.assetType}:${a.assetId}`}>
                  {a.assetType === 'project_media' ? '项目素材' : '知识图片'} · {a.name}
                </option>
              ))}
            </select>
            <select className="kb-input" aria-label="标签组" style={{ height: 28, width: 90 }} value={tagGroup} onChange={(e) => setTagGroup(e.target.value as TagGroup)}>
              {GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
            </select>
            <input className="kb-input" aria-label="标签" style={{ height: 28, width: 120 }} placeholder="标签，如 现代" value={tag} onChange={(e) => setTag(e.target.value)} />
            <input className="kb-input" aria-label="许可" style={{ height: 28, width: 110 }} placeholder="许可（可选）" value={license} onChange={(e) => setLicense(e.target.value)} />
            <input className="kb-input" aria-label="备注" style={{ height: 28, width: 130 }} placeholder="备注（可选）" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={add}>添加标签</Button>
          </div>
          <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {tags.length === 0 && <span className="kb-caption">该素材还没有标签</span>}
            {tags.map((t) => (
              <span key={t.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Chip tone="neutral" style={{ fontSize: 11 }}>{GROUPS.find((g) => g.key === t.tagGroup)?.label || t.tagGroup}：{t.tag}{t.license ? ` · ${t.license}` : ''}</Chip>
                <button className="kb-icon-btn" title="删除标签" disabled={busy} onClick={() => remove(t)} style={{ fontSize: 12 }}>×</button>
              </span>
            ))}
          </div>
        </>
      )}

      <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--kb-line)', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="kb-caption">按标签检索</span>
        <select className="kb-input" aria-label="检索标签组" style={{ height: 28, width: 90 }} value={searchGroup} onChange={(e) => setSearchGroup(e.target.value as '' | TagGroup)}>
          <option value="">全部组</option>
          {GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
        </select>
        <input className="kb-input" aria-label="检索标签" style={{ height: 28, width: 130 }} placeholder="标签内容（可选）" value={searchTag} onChange={(e) => setSearchTag(e.target.value)} />
        <Button size="sm" variant="ghost" loading={busy} style={{ height: 28 }} onClick={search}>检索</Button>
        <span className="kb-caption">命中 {results.length} 个素材</span>
      </div>
      {results.length > 0 && (
        <div style={{ marginTop: 6, display: 'grid', gap: 4 }}>
          {results.map((r) => (
            <div key={`${r.asset.assetType}:${r.asset.assetId}`} className="kb-caption">
              {r.asset.assetType === 'project_media' ? '项目素材' : '知识图片'} · {r.asset.name} · {r.tags.map((t) => `${t.tagGroup}:${t.tag}`).join('、')}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};

export default StyleTagsPanel;
