import React, { useEffect, useState } from 'react';
import { Download, FileArchive, FileCode2, Presentation } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { ScreenHeader } from './ScreenHeader';
import { Deliverable, fetchDeliverables, updateDeliverableReview } from '../api/studioClient';

const typeIcon = (type: string) => {
  if (type === 'pptx') return <Presentation size={22} />;
  if (type === 'html') return <FileCode2 size={22} />;
  return <FileArchive size={22} />;
};

const reviewChip = (review: string) => {
  if (review === 'passed') return <Chip tone="ok" dot>已通过</Chip>;
  if (review === 'rejected') return <Chip tone="err" dot>已退回</Chip>;
  return <Chip tone="warn" dot>待审核</Chip>;
};

const DeliverablesScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
  const [items, setItems] = useState<Deliverable[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await fetchDeliverables());
    } catch (err: any) {
      setError(err?.message || '交付物加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const review = async (item: Deliverable, status: 'passed' | 'rejected') => {
    try {
      await updateDeliverableReview(item.id, status);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '审核更新失败');
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <ScreenHeader
        title="交付物"
        desc="任务项生成的 PPTX / HTML 会汇总到这里；版本与审核状态可追溯"
        actions={
          <Button size="sm" variant="ghost" onClick={load}>刷新</Button>
        }
      />

      {error && <div className="notice notice--warn" style={{ marginBottom: 12 }}>{error}</div>}
      {loading && <div className="kb-caption" style={{ padding: 12 }}>加载中…</div>}

      {!loading && items.length === 0 && !error && (
        <Card>
          <p className="kb-body" style={{ margin: 0, fontSize: 13 }}>还没有交付物</p>
          <p className="kb-caption" style={{ marginTop: 4 }}>去任务单里执行任务项，审核后在卡片上点「PPTX」或「HTML」生成。</p>
        </Card>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
        {items.map((item) => (
          <Card key={item.id} flush hover>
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
                    {item.title}
                  </div>
                  <div className="kb-caption" style={{ marginTop: 3 }}>
                    {item.type.toUpperCase()} · v{item.version}{item.briefTitle ? ` · ${item.briefTitle}` : ''}
                  </div>
                </div>
                <span style={{ marginLeft: 'auto' }}>{reviewChip(item.reviewStatus)}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', marginTop: 12 }}>
                <span className="kb-caption">{String(item.createdAt).slice(0, 10)}</span>
                {item.reviewStatus === 'none' && (
                  <>
                    <Button size="sm" variant="ghost" style={{ height: 26, padding: '0 6px', marginLeft: 8 }} onClick={() => review(item, 'passed')}>通过</Button>
                    <Button size="sm" variant="ghost" style={{ height: 26, padding: '0 6px' }} onClick={() => review(item, 'rejected')}>退回</Button>
                  </>
                )}
                <a
                  href={item.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="kb-btn kb-btn--ghost kb-btn--sm"
                  style={{ marginLeft: 'auto', height: 28, padding: '0 8px', textDecoration: 'none' }}
                  onClick={() => onNotify?.(`正在下载 ${item.type.toUpperCase()}`)}
                >
                  <Download size={13} /> 下载
                </a>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default DeliverablesScreen;
