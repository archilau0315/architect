import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileArchive, FileCode2, Presentation } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { ScreenHeader } from './ScreenHeader';
import { useStudioUi } from '../ui/theme';
import { Deliverable, fetchDeliverables, updateDeliverableReview } from '../api/studioClient';

/** 屏幕内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '交付物',
    desc: '任务项生成的 PPTX / HTML 会汇总到这里；同一任务项的多个版本可切换查看',
    refresh: '刷新',
    loading: '加载中…',
    emptyTitle: '还没有交付物',
    emptyHint: '去任务单里执行任务项，审核后在卡片上点「PPTX」或「HTML」生成。',
    passed: '已通过',
    rejected: '已退回',
    pending: '待审核',
    approve: '通过',
    sendBack: '退回',
    download: '下载',
    loadFailed: '交付物加载失败',
    reviewFailed: '审核更新失败'
  },
  en: {
    title: 'Deliverables',
    desc: 'PPTX / HTML files generated from task items land here; you can switch between versions of the same task item',
    refresh: 'Refresh',
    loading: 'Loading…',
    emptyTitle: 'No deliverables yet',
    emptyHint: 'Run a task item in a task sheet, approve it, then tap "PPTX" or "HTML" on the card to generate.',
    passed: 'Approved',
    rejected: 'Sent back',
    pending: 'Pending review',
    approve: 'Approve',
    sendBack: 'Send back',
    download: 'Download',
    loadFailed: 'Failed to load deliverables',
    reviewFailed: 'Failed to update review'
  }
};

const typeIcon = (type: string) => {
  if (type === 'pptx') return <Presentation size={22} />;
  if (type === 'html') return <FileCode2 size={22} />;
  return <FileArchive size={22} />;
};

const reviewChip = (review: string, s: { passed: string; rejected: string; pending: string }) => {
  if (review === 'passed') return <Chip tone="ok" dot>{s.passed}</Chip>;
  if (review === 'rejected') return <Chip tone="err" dot>{s.rejected}</Chip>;
  return <Chip tone="warn" dot>{s.pending}</Chip>;
};

type Group = { key: string; title: string; briefTitle?: string | null; versions: Deliverable[] };

const DeliverablesScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
  const [items, setItems] = useState<Deliverable[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Record<string, number>>({});

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await fetchDeliverables());
    } catch (err: any) {
      setError(err?.message || s.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const groups = useMemo<Group[]>(() => {
    const map = new Map<string, Group>();
    items.forEach((item) => {
      const key = item.itemId ? `item-${item.itemId}` : `${item.briefTitle || ''}|${item.title}`;
      if (!map.has(key)) map.set(key, { key, title: item.title, briefTitle: item.briefTitle, versions: [] });
      map.get(key)!.versions.push(item);
    });
    return [...map.values()]
      .map((group) => ({ ...group, versions: group.versions.sort((a, b) => b.version - a.version) }))
      .sort((a, b) => String(b.versions[0].createdAt).localeCompare(String(a.versions[0].createdAt)));
  }, [items]);

  const activeOf = (group: Group) => group.versions.find((v) => v.id === picked[group.key]) || group.versions[0];

  const review = async (item: Deliverable, status: 'passed' | 'rejected') => {
    try {
      await updateDeliverableReview(item.id, status);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.reviewFailed);
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <ScreenHeader
        title={s.title}
        desc={s.desc}
        actions={<Button size="sm" variant="ghost" onClick={load}>{s.refresh}</Button>}
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}
      {loading && <div className="kb-caption" style={{ padding: 12 }}>{s.loading}</div>}

      {!loading && items.length === 0 && !error && (
        <Card>
          <p className="kb-body" style={{ margin: 0, fontSize: 13 }}>{s.emptyTitle}</p>
          <p className="kb-caption" style={{ marginTop: 4 }}>{s.emptyHint}</p>
        </Card>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
        {groups.map((group) => {
          const item = activeOf(group);
          return (
            <Card key={group.key} flush hover>
              <div style={{
                height: 140, display: 'grid', placeItems: 'center',
                background: 'var(--kb-surface-2)', color: 'var(--kb-text-3)',
                borderBottom: '1px solid var(--kb-line)'
              }}>
                {typeIcon(item.type)}
              </div>
              <div style={{ padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="kb-subtitle" style={{ fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {group.title}
                    </div>
                    <div className="kb-caption" style={{ marginTop: 3 }}>
                      {item.type.toUpperCase()} · v{item.version}
                      {group.briefTitle ? ` · ${group.briefTitle}` : ''}
                      {group.versions.length > 1 ? (zh ? ` · 共 ${group.versions.length} 版` : ` · ${group.versions.length} versions`) : ''}
                    </div>
                  </div>
                  <span style={{ marginLeft: 'auto' }}>{reviewChip(item.reviewStatus, s)}</span>
                </div>

                {group.versions.length > 1 && (
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 10 }}>
                    {group.versions.map((version) => {
                      const active = version.id === item.id;
                      return (
                        <button
                          key={version.id}
                          type="button"
                          onClick={() => setPicked((prev) => ({ ...prev, [group.key]: version.id }))}
                          className="kb-btn kb-btn--ghost kb-btn--sm"
                          style={{
                            height: 24, padding: '0 8px', fontSize: 11,
                            border: active ? '1px solid var(--kb-accent)' : '1px solid var(--kb-line)',
                            color: active ? 'var(--kb-accent)' : 'var(--kb-text-3)'
                          }}
                          title={zh ? `查看 v${version.version}` : `View v${version.version}`}
                        >
                          v{version.version}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', marginTop: 12 }}>
                  <span className="kb-caption">{String(item.createdAt).slice(0, 10)}</span>
                  {item.reviewStatus === 'none' && (
                    <>
                      <Button size="sm" variant="ghost" style={{ height: 26, padding: '0 6px', marginLeft: 8 }} onClick={() => review(item, 'passed')}>{s.approve}</Button>
                      <Button size="sm" variant="ghost" style={{ height: 26, padding: '0 6px' }} onClick={() => review(item, 'rejected')}>{s.sendBack}</Button>
                    </>
                  )}
                  <a
                    href={item.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="kb-btn kb-btn--ghost kb-btn--sm"
                    style={{ marginLeft: 'auto', height: 28, padding: '0 8px', textDecoration: 'none' }}
                    onClick={() => onNotify?.(zh ? `正在下载 v${item.version} ${item.type.toUpperCase()}` : `Downloading v${item.version} ${item.type.toUpperCase()}`)}
                  >
                    <Download size={13} /> {s.download}
                  </a>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default DeliverablesScreen;
