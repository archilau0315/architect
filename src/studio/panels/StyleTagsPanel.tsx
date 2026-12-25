import React, { useEffect, useState } from 'react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import IconButton from '../../ui/IconButton';
import Select from '../../ui/Select';
import TextField from '../../ui/TextField';
import { useStudioUi } from '../ui/theme';
import {
  AssetTag,
  TaggingAsset,
  addAssetTag,
  fetchAssetTags,
  fetchTaggingAssets,
  removeAssetTag,
  searchAssetsByTags
} from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '风格标签与案例标注',
    hint: '人工标签（风格/空间/材料/场景）+ 来源许可，可检索',
    empty: '当前项目没有可标注的素材（需先生成/导入图片或项目素材）。',
    loadAssetsFailed: '素材加载失败',
    loadTagsFailed: '标签加载失败',
    selectAssetFirst: '请先选择素材',
    tagRequired: '请填写标签',
    tagAdded: '标签已添加',
    addTagFailed: '添加标签失败',
    tagRemoved: '标签已删除',
    removeTagFailed: '删除标签失败',
    searchRequired: '请选择标签组或输入标签',
    searchFailed: '检索失败',
    selectAsset: '选择素材',
    tagGroupLabel: '标签组',
    tagLabel: '标签',
    tagPlaceholder: '标签，如 现代',
    licenseLabel: '许可',
    licensePlaceholder: '许可（可选）',
    noteLabel: '备注',
    notePlaceholder: '备注（可选）',
    addTag: '添加标签',
    noTags: '该素材还没有标签',
    removeTag: '删除标签',
    searchByTag: '按标签检索',
    searchGroupLabel: '检索标签组',
    allGroups: '全部组',
    searchTagLabel: '检索标签',
    searchTagPlaceholder: '标签内容（可选）',
    search: '检索',
    projectMedia: '项目素材',
    knowledgeImage: '知识图片',
    groupStyle: '风格',
    groupSpace: '空间',
    groupMaterial: '材料',
    groupScene: '场景'
  },
  en: {
    title: 'Style tags & case tagging',
    hint: 'Manual tags (style / space / material / scene) with source license, fully searchable',
    empty: 'No taggable assets in this project yet (generate or import images or project media first).',
    loadAssetsFailed: 'Failed to load assets',
    loadTagsFailed: 'Failed to load tags',
    selectAssetFirst: 'Select an asset first',
    tagRequired: 'Please enter a tag',
    tagAdded: 'Tag added',
    addTagFailed: 'Failed to add tag',
    tagRemoved: 'Tag removed',
    removeTagFailed: 'Failed to remove tag',
    searchRequired: 'Pick a tag group or enter a tag',
    searchFailed: 'Search failed',
    selectAsset: 'Select asset',
    tagGroupLabel: 'Tag group',
    tagLabel: 'Tag',
    tagPlaceholder: 'Tag, e.g. Modern',
    licenseLabel: 'License',
    licensePlaceholder: 'License (optional)',
    noteLabel: 'Note',
    notePlaceholder: 'Note (optional)',
    addTag: 'Add tag',
    noTags: 'No tags on this asset yet',
    removeTag: 'Remove tag',
    searchByTag: 'Search by tag',
    searchGroupLabel: 'Search tag group',
    allGroups: 'All groups',
    searchTagLabel: 'Search tag',
    searchTagPlaceholder: 'Tag text (optional)',
    search: 'Search',
    projectMedia: 'Project media',
    knowledgeImage: 'Knowledge image',
    groupStyle: 'Style',
    groupSpace: 'Space',
    groupMaterial: 'Material',
    groupScene: 'Scene'
  }
};

type TextKey = keyof typeof TEXT.zh;

/** 标签组只保留 key，文案按语言取词 */
const GROUPS = ['style', 'space', 'material', 'scene'] as const;
type TagGroup = typeof GROUPS[number];
const GROUP_KEY: Record<TagGroup, TextKey> = {
  style: 'groupStyle', space: 'groupSpace', material: 'groupMaterial', scene: 'groupScene'
};

/** E-01 风格标签与案例标注（项目级） */
const StyleTagsPanel: React.FC<{ projectId: number; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const groupLabel = (key: string) => (GROUP_KEY[key as TagGroup] ? s[GROUP_KEY[key as TagGroup]] : key);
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
    } catch (err: any) { onNotify?.(err?.message || s.loadAssetsFailed); }
  };
  const loadTags = async (asset: TaggingAsset | null) => {
    if (!asset) { setTags([]); return; }
    try { setTags(await fetchAssetTags(asset.assetType, asset.assetId)); }
    catch (err: any) { onNotify?.(err?.message || s.loadTagsFailed); }
  };

  useEffect(() => { void loadAssets(); }, [projectId]);
  useEffect(() => { void loadTags(selected); }, [assetKey]);

  const add = async () => {
    if (!selected) { onNotify?.(s.selectAssetFirst); return; }
    if (!tag.trim()) { onNotify?.(s.tagRequired); return; }
    setBusy(true);
    try {
      await addAssetTag({ assetType: selected.assetType, assetId: selected.assetId, tagGroup, tag: tag.trim(), license: license.trim(), note: note.trim() });
      onNotify?.(s.tagAdded);
      setTag(''); setNote('');
      await loadTags(selected);
    } catch (err: any) { onNotify?.(err?.message || s.addTagFailed); }
    finally { setBusy(false); }
  };

  const remove = async (item: AssetTag) => {
    setBusy(true);
    try {
      await removeAssetTag(item.id);
      onNotify?.(s.tagRemoved);
      await loadTags(selected);
      if (searchTag || searchGroup) setResults(await searchAssetsByTags({ tagGroup: searchGroup || null, tag: searchTag || null, projectId }));
    } catch (err: any) { onNotify?.(err?.message || s.removeTagFailed); }
    finally { setBusy(false); }
  };

  const search = async () => {
    if (!searchTag.trim() && !searchGroup) { onNotify?.(s.searchRequired); return; }
    setBusy(true);
    try { setResults(await searchAssetsByTags({ tagGroup: searchGroup || null, tag: searchTag.trim() || null, projectId })); }
    catch (err: any) { onNotify?.(err?.message || s.searchFailed); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span className="kb-label">{s.title}</span>
        <Chip>{zh ? `${assets.length} 个素材` : `${assets.length} item(s)`}</Chip>
        <span className="kb-caption">{s.hint}</span>
      </div>

      {assets.length === 0 ? (
        <p className="kb-caption" style={{ margin: 0 }}>{s.empty}</p>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <Select className="flex-1" aria-label={s.selectAsset} style={{ height: 28, minWidth: 220 }} value={assetKey} onChange={(e) => setAssetKey(e.target.value)}>
              {assets.map((a) => (
                <option key={`${a.assetType}:${a.assetId}`} value={`${a.assetType}:${a.assetId}`}>
                  {a.assetType === 'project_media' ? s.projectMedia : s.knowledgeImage} · {a.name}
                </option>
              ))}
            </Select>
            <Select aria-label={s.tagGroupLabel} style={{ height: 28, width: 90 }} value={tagGroup} onChange={(e) => setTagGroup(e.target.value as TagGroup)}>
              {GROUPS.map((g) => <option key={g} value={g}>{groupLabel(g)}</option>)}
            </Select>
            <TextField aria-label={s.tagLabel} style={{ height: 28, width: 120 }} placeholder={s.tagPlaceholder} value={tag} onChange={(e) => setTag(e.target.value)} />
            <TextField aria-label={s.licenseLabel} style={{ height: 28, width: 110 }} placeholder={s.licensePlaceholder} value={license} onChange={(e) => setLicense(e.target.value)} />
            <TextField aria-label={s.noteLabel} style={{ height: 28, width: 130 }} placeholder={s.notePlaceholder} value={note} onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" variant="tonal" loading={busy} style={{ height: 28 }} onClick={add}>{s.addTag}</Button>
          </div>
          <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {tags.length === 0 && <span className="kb-caption">{s.noTags}</span>}
            {tags.map((t) => (
              <span key={t.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Chip tone="neutral" style={{ fontSize: 11 }}>{groupLabel(t.tagGroup)}{zh ? '：' : ': '}{t.tag}{t.license ? ` · ${t.license}` : ''}</Chip>
                <IconButton label={s.removeTag} disabled={busy} onClick={() => remove(t)} style={{ fontSize: 12 }}>×</IconButton>
              </span>
            ))}
          </div>
        </>
      )}

      <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--kb-line)', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="kb-caption">{s.searchByTag}</span>
        <Select aria-label={s.searchGroupLabel} style={{ height: 28, width: 90 }} value={searchGroup} onChange={(e) => setSearchGroup(e.target.value as '' | TagGroup)}>
          <option value="">{s.allGroups}</option>
          {GROUPS.map((g) => <option key={g} value={g}>{groupLabel(g)}</option>)}
        </Select>
        <TextField aria-label={s.searchTagLabel} style={{ height: 28, width: 130 }} placeholder={s.searchTagPlaceholder} value={searchTag} onChange={(e) => setSearchTag(e.target.value)} />
        <Button size="sm" variant="ghost" loading={busy} style={{ height: 28 }} onClick={search}>{s.search}</Button>
        <span className="kb-caption">{zh ? `命中 ${results.length} 个素材` : `${results.length} match(es)`}</span>
      </div>
      {results.length > 0 && (
        <div style={{ marginTop: 6, display: 'grid', gap: 4 }}>
          {results.map((r) => (
            <div key={`${r.asset.assetType}:${r.asset.assetId}`} className="kb-caption">
              {r.asset.assetType === 'project_media' ? s.projectMedia : s.knowledgeImage} · {r.asset.name} · {r.tags.map((t) => `${t.tagGroup}:${t.tag}`).join(zh ? '、' : ', ')}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};

export default StyleTagsPanel;
