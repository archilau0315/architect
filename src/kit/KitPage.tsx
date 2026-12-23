/**
 * 设计系统预览页（#/kit）
 * 作用：锁视觉、验组件；不接业务数据。
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Check, Copy, Image as ImageIcon, LayoutGrid, List,
  Moon, Plus, Search, Settings, Sun, Video, X
} from 'lucide-react';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import Card from '../ui/Card';
import Chip from '../ui/Chip';
import TextField from '../ui/TextField';
import Tabs from '../ui/Tabs';
import Segmented from '../ui/Segmented';
import ListRow from '../ui/ListRow';
import Sheet from '../ui/Sheet';
import Dialog from '../ui/Dialog';
import Panel from '../ui/Panel';
import Select from '../ui/Select';
import Textarea from '../ui/Textarea';
import Loading from '../ui/Loading';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import Table, { Th, Td } from '../ui/Table';
import '../ui/tokens.css';

const Section: React.FC<{ title: string; desc?: string; children: React.ReactNode }> = ({ title, desc, children }) => (
  <section style={{ display: 'grid', gap: 12, marginBottom: 40 }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
      <h2 className="kb-subtitle">{title}</h2>
      {desc && <span className="kb-caption">{desc}</span>}
    </div>
    {children}
  </section>
);

const Swatch: React.FC<{ name: string; value: string; text?: string }> = ({ name, value, text }) => (
  <div style={{ display: 'grid', gap: 6 }}>
    <div style={{ height: 48, borderRadius: 10, background: value, border: '1px solid var(--kb-line)' }} />
    <div className="kb-caption" style={{ color: 'var(--kb-text-2)' }}>{name}</div>
    <div className="kb-caption" style={{ fontFamily: 'var(--kb-mono)' }}>{text || value}</div>
  </div>
);

const KitPage: React.FC = () => {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [tab, setTab] = useState('props');
  const [view, setView] = useState('canvas');
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [row, setRow] = useState('canvas');
  const [name, setName] = useState('');

  useEffect(() => {
    const prev = document.documentElement.getAttribute('data-theme') || '';
    document.documentElement.setAttribute('data-theme', theme);
    return () => {
      if (prev) document.documentElement.setAttribute('data-theme', prev);
      else document.documentElement.removeAttribute('data-theme');
    };
  }, [theme]);

  const surfaces = useMemo(
    () => [
      { name: 'bg', value: 'var(--kb-bg)' },
      { name: 'surface', value: 'var(--kb-surface)' },
      { name: 'surface-2', value: 'var(--kb-surface-2)' },
      { name: 'surface-3', value: 'var(--kb-surface-3)' },
      { name: 'line', value: 'var(--kb-line)' }
    ],
    []
  );

  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        background: 'var(--kb-bg)',
        color: 'var(--kb-text)',
        fontFamily: 'var(--kb-font)',
        WebkitFontSmoothing: 'antialiased'
      }}
    >
      <header
        style={{
          position: 'sticky', top: 0, zIndex: 10,
          background: 'var(--kb-surface)', borderBottom: '1px solid var(--kb-line)'
        }}
      >
        <div style={{
          maxWidth: 1080, margin: '0 auto', height: 56, padding: '0 24px',
          display: 'flex', alignItems: 'center', gap: 12
        }}>
          <div style={{
            width: 26, height: 26, borderRadius: 7, display: 'grid', placeItems: 'center',
            background: 'var(--kb-accent)', color: 'var(--kb-on-accent)', fontSize: 12, fontWeight: 600
          }}>K</div>
          <span style={{ fontSize: 14, fontWeight: 600 }}>KBITAI 设计系统</span>
          <Chip tone="accent">v4 · UI-0</Chip>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Segmented
              items={[
                { id: 'light', label: '亮', icon: <Sun size={13} /> },
                { id: 'dark', label: '暗', icon: <Moon size={13} /> }
              ]}
              value={theme}
              onChange={(v) => setTheme(v as 'light' | 'dark')}
            />
            <a href="./" className="kb-btn kb-btn--ghost kb-btn--sm" style={{ textDecoration: 'none' }}>返回应用</a>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 1080, margin: '0 auto', padding: '40px 24px 80px' }}>
        <div style={{ marginBottom: 40 }}>
          <h1 className="kb-display" style={{ margin: 0 }}>克制的界面语言</h1>
          <p className="kb-body" style={{ marginTop: 8, color: 'var(--kb-text-2)', maxWidth: 620 }}>
            一个强调色、六档字号、四档间距、三档圆角。所有组件都在亮暗两套下校验，
            不用渐变、发光和玻璃。
          </p>
        </div>

        <Section title="颜色" desc="表面靠亮度分层，描边只做发丝线">
          <Card>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 16 }}>
              {surfaces.map((s) => <Swatch key={s.name} {...s} />)}
            </div>
            <div style={{ height: 1, background: 'var(--kb-line)', margin: '16px 0' }} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 16 }}>
              <Swatch name="accent" value="var(--kb-accent)" />
              <Swatch name="accent-soft" value="var(--kb-accent-soft)" />
              <Swatch name="text" value="var(--kb-text)" />
              <Swatch name="ok" value="var(--kb-ok)" />
              <Swatch name="warn" value="var(--kb-warn)" />
            </div>
          </Card>
        </Section>

        <Section title="字号" desc="11 / 12 / 14 / 16 / 20 / 28">
          <Card>
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>28/36</span>
                <span className="kb-display">设计有形，科技无界</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>20/28</span>
                <span className="kb-title">项目空间与交付</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>16/24</span>
                <span className="kb-subtitle">任务单 · 湖畔民宿招商提案</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>14/22</span>
                <span className="kb-body">正文用于说明、表单与内容，行高 1.6 左右。</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>12/18</span>
                <span className="kb-label">标签 · 按钮 · 次级信息</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>11/16</span>
                <span className="kb-caption">辅助说明 · 时间 · 计数</span>
              </div>
            </div>
          </Card>
        </Section>

        <Section title="按钮" desc="36 / 32 两种高度，四种语气">
          <Card>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <Button icon={<Plus size={14} />}>新建任务单</Button>
              <Button variant="tonal" icon={<LayoutGrid size={14} />}>拆分视图</Button>
              <Button variant="ghost">取消</Button>
              <Button variant="danger">删除</Button>
              <Button loading>生成中</Button>
              <Button disabled>不可用</Button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginTop: 14 }}>
              <Button size="sm" icon={<Check size={13} />}>保存</Button>
              <Button size="sm" variant="tonal">预览</Button>
              <Button size="sm" variant="ghost" icon={<Copy size={13} />}>复制</Button>
            </div>
          </Card>
        </Section>

        <Section title="图标按钮与 Chip" desc="32px 圆形，状态用点或浅底">
          <Card>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <IconButton label="搜索"><Search size={16} /></IconButton>
              <IconButton label="新建"><Plus size={16} /></IconButton>
              <IconButton label="设置" active><Settings size={16} /></IconButton>
              <IconButton label="关闭"><X size={16} /></IconButton>
              <div style={{ width: 1, height: 20, background: 'var(--kb-line)', margin: '0 8px' }} />
              <Chip>默认</Chip>
              <Chip tone="accent">进行中</Chip>
              <Chip tone="ok" dot>已完成</Chip>
              <Chip tone="warn" dot>待审核</Chip>
              <Chip tone="err" dot>失败</Chip>
            </div>
          </Card>
        </Section>

        <Section title="表单" desc="36px 输入，聚焦 3px 光晕">
          <Card>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <TextField
                label="项目名称"
                placeholder="例如：湖畔民宿 · 2026"
                value={name}
                onChange={(e) => setName(e.target.value)}
                hint="用于画布与交付物的归档"
              />
              <TextField label="甲方联系人" placeholder="姓名 / 邮箱" error="请填写可联系的方式" />
            </div>
          </Card>
        </Section>

        <Section title="导航" desc="Tabs 用于页签，Segmented 用于视图切换">
          <Card>
            <Tabs
              items={[
                { id: 'props', label: '属性' },
                { id: 'knowledge', label: '知识' },
                { id: 'agents', label: '员工' },
                { id: 'tasks', label: '任务' }
              ]}
              value={tab}
              onChange={setTab}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
              <Segmented
                items={[
                  { id: 'canvas', label: '画布', icon: <LayoutGrid size={13} /> },
                  { id: 'list', label: '列表', icon: <List size={13} /> },
                  { id: 'board', label: '看板', icon: <ImageIcon size={13} /> }
                ]}
                value={view}
                onChange={setView}
              />
              <span className="kb-caption">当前视图：{view}</span>
            </div>
          </Card>
        </Section>

        <Section title="列表与卡片" desc="44px 行高，选中用强调色淡底">
          <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16 }}>
            <Card>
              <div style={{ display: 'grid', gap: 2 }}>
                <ListRow title="画布" icon={<LayoutGrid size={16} />} active={row === 'canvas'} onClick={() => setRow('canvas')} />
                <ListRow title="知识库" icon={<Search size={16} />} meta="12" active={row === 'knowledge'} onClick={() => setRow('knowledge')} />
                <ListRow title="视频" icon={<Video size={16} />} meta="3" active={row === 'video'} onClick={() => setRow('video')} />
              </div>
            </Card>
            <Card hover>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 32, height: 32, borderRadius: 8, background: 'var(--kb-accent-soft)',
                  display: 'grid', placeItems: 'center', color: 'var(--kb-accent)'
                }}><ImageIcon size={16} /></div>
                <div style={{ minWidth: 0 }}>
                  <div className="kb-subtitle" style={{ fontSize: 13 }}>主视觉 · 方案 A</div>
                  <div className="kb-caption">静物棚拍 · 已生成 3 个变体</div>
                </div>
                <Chip tone="ok" dot>已完成</Chip>
              </div>
              <div style={{ height: 120, borderRadius: 8, background: 'var(--kb-surface-2)', marginTop: 12 }} />
            </Card>
          </div>
        </Section>

        <Section title="下拉与多行" desc="和输入框同一套标签、说明与错误位">
          <Card>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <Select label="模型能力" defaultValue="image">
                <option value="image">图像生成</option>
                <option value="video">视频生成</option>
                <option value="edit">局部重绘</option>
              </Select>
              <Select label="输出比例" defaultValue="16:9" hint="影响交付物默认画幅">
                <option value="16:9">16:9 横版</option>
                <option value="4:3">4:3 画册</option>
                <option value="1:1">1:1 方图</option>
              </Select>
            </div>
            <div style={{ marginTop: 16 }}>
              <Textarea label="画面描述" rows={3} placeholder="例如：清晨的湖面，薄雾，远山" hint="越具体，结果越稳定" />
            </div>
          </Card>
        </Section>

        <Section title="面板与表格" desc="面板头固定 56，表格行高 44">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <Panel
              title="交付物"
              actions={<Chip tone="accent">3 个</Chip>}
              footer={<><Button size="sm" variant="tonal">导出</Button><Button size="sm" variant="ghost">刷新</Button></>}
              style={{ height: 240 }}
            >
              <div style={{ display: 'grid', gap: 8 }}>
                <div className="kb-body">主视觉 · 方案 A</div>
                <div className="kb-caption">静物棚拍 · 2048×2048</div>
                <div className="kb-body">主视觉 · 方案 B</div>
                <div className="kb-caption">暖调侧光 · 2048×2048</div>
                <div className="kb-body">空间效果 · 方案 C</div>
                <div className="kb-caption">黄昏外景 · 2048×2048</div>
              </div>
            </Panel>
            <Panel title="用量" flush>
              <Table compact>
                <thead>
                  <tr><Th>模型</Th><Th num>张数</Th><Th num>积分</Th></tr>
                </thead>
                <tbody>
                  <tr><Td>图像 · 标准</Td><Td num>128</Td><Td num>256</Td></tr>
                  <tr><Td>图像 · 高清</Td><Td num>42</Td><Td num>168</Td></tr>
                  <tr><Td>视频 · 5s</Td><Td num>6</Td><Td num>90</Td></tr>
                </tbody>
              </Table>
            </Panel>
          </div>
        </Section>

        <Section title="状态" desc="加载、空、错误三种停顿统一用原语">
          <Card>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
              <Loading label="正在生成 2 张图片" />
              <EmptyState
                icon={<ImageIcon size={20} />}
                title="还没有交付物"
                description="生成完成后会自动归档到这里"
                action={<Button size="sm" variant="tonal">新建任务</Button>}
              />
              <ErrorState
                title="生成失败"
                message="模型返回超时，请稍后重试"
                action={<Button size="sm" variant="ghost">重试</Button>}
              />
            </div>
          </Card>
        </Section>

        <Section title="浮层" desc="右侧抽屉用于检查器，居中弹窗用于确认">
          <Card>
            <div style={{ display: 'flex', gap: 10 }}>
              <Button variant="tonal" onClick={() => setSheet(true)}>打开检查器</Button>
              <Button variant="ghost" onClick={() => setDialog(true)}>批量执行确认</Button>
            </div>
          </Card>
        </Section>

        <Section title="间距与圆角" desc="4 / 8 / 12 / 16 / 24 / 32">
          <Card>
            <div style={{ display: 'flex', gap: 16, alignItems: 'flex-end' }}>
              {[4, 8, 12, 16, 24, 32].map((n) => (
                <div key={n} style={{ display: 'grid', gap: 6, justifyItems: 'center' }}>
                  <div style={{ width: n, height: n, background: 'var(--kb-accent)', borderRadius: 2 }} />
                  <span className="kb-caption">{n}</span>
                </div>
              ))}
              <div style={{ width: 1, height: 32, background: 'var(--kb-line)' }} />
              {[8, 12, 16].map((r) => (
                <div key={r} style={{ display: 'grid', gap: 6, justifyItems: 'center' }}>
                  <div style={{ width: 40, height: 40, background: 'var(--kb-surface-2)', border: '1px solid var(--kb-line)', borderRadius: r }} />
                  <span className="kb-caption">r{r}</span>
                </div>
              ))}
            </div>
          </Card>
        </Section>
      </main>

      <Sheet
        open={sheet}
        title="属性"
        onClose={() => setSheet(false)}
        footer={<Button block>生成</Button>}
      >
        <div style={{ display: 'grid', gap: 16 }}>
          <TextField label="模型" value="Gemini 2.5 Pro" readOnly />
          <TextField label="比例" value="16:9" readOnly />
          <div style={{ display: 'flex', gap: 8 }}>
            <Chip tone="accent">参考 2 张</Chip>
            <Chip>约 8 秒</Chip>
          </div>
          <p className="kb-caption">选中卡片或连线时，这里显示它的属性与引用。</p>
        </div>
      </Sheet>

      <Dialog
        open={dialog}
        title="确认执行"
        onClose={() => setDialog(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(false)}>取消</Button>
            <Button onClick={() => setDialog(false)}>确认执行 6 项</Button>
          </>
        }
      >
        <p className="kb-body" style={{ marginTop: 0 }}>
          将创建 6 个任务，预计消耗 12 次生成。执行前你可以取消或调整范围。
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <Chip>PPT 3 页</Chip>
          <Chip>图片 2 张</Chip>
          <Chip>HTML 1 个</Chip>
        </div>
      </Dialog>
    </div>
  );
};

export default KitPage;
