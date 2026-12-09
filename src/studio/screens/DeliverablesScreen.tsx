import React from 'react';
import { Download, FileArchive, FileCode2, Presentation } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import { ScreenHeader } from './ScreenHeader';
import { deliverables } from './mock';

const typeIcon = (type: string) => {
  if (type === 'PPTX') return <Presentation size={22} />;
  if (type === 'HTML') return <FileCode2 size={22} />;
  return <FileArchive size={22} />;
};

const reviewChip = (review: string) => {
  if (review === 'passed') return <Chip tone="ok" dot>已通过</Chip>;
  if (review === 'pending') return <Chip tone="warn" dot>待审核</Chip>;
  return <Chip tone="err" dot>已退回</Chip>;
};

const DeliverablesScreen: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => (
  <div style={{ padding: 20 }}>
    <ScreenHeader
      title="交付物"
      desc="版本、审核与打包；未通过审核的版本不可作为客户版"
      actions={
        <Button size="sm" variant="tonal" icon={<Download size={14} />} onClick={() => onNotify?.('打包下载：接入 P3 后可用')}>
          打包下载
        </Button>
      }
    />

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
      {deliverables.map((item) => (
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
                  {item.name}
                </div>
                <div className="kb-caption" style={{ marginTop: 3 }}>{item.type} · {item.version} · {item.size}</div>
              </div>
              <span style={{ marginLeft: 'auto' }}>{reviewChip(item.review)}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', marginTop: 12 }}>
              <span className="kb-caption">{item.updatedAt}</span>
              <button className="kb-btn kb-btn--ghost kb-btn--sm" style={{ marginLeft: 'auto', height: 28, padding: '0 8px' }}>
                <Download size={13} /> 下载
              </button>
            </div>
          </div>
        </Card>
      ))}
    </div>
  </div>
);

export default DeliverablesScreen;
