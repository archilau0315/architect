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
import { useLang } from '../studio/ui/theme';
import { KIT_TEXT as TEXT } from './kitText';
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
  const s = TEXT[useLang()];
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
          <span style={{ fontSize: 14, fontWeight: 600 }}>{s.title}</span>
          <Chip tone="accent">v4 · UI-0</Chip>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Segmented
              items={[
                { id: 'light', label: s.themeLight, icon: <Sun size={13} /> },
                { id: 'dark', label: s.themeDark, icon: <Moon size={13} /> }
              ]}
              value={theme}
              onChange={(v) => setTheme(v as 'light' | 'dark')}
            />
            <a href="./" className="kb-btn kb-btn--ghost kb-btn--sm" style={{ textDecoration: 'none' }}>{s.back}</a>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 1080, margin: '0 auto', padding: '40px 24px 80px' }}>
        <div style={{ marginBottom: 40 }}>
          <h1 className="kb-display" style={{ margin: 0 }}>{s.h1}</h1>
          <p className="kb-body" style={{ marginTop: 8, color: 'var(--kb-text-2)', maxWidth: 620 }}>
            {s.intro}
          </p>
        </div>

        <Section title={s.secColor} desc={s.secColorDesc}>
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

        <Section title={s.secType} desc="11 / 12 / 14 / 16 / 20 / 28">
          <Card>
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>28/36</span>
                <span className="kb-display">{s.t28}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>20/28</span>
                <span className="kb-title">{s.t20}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>16/24</span>
                <span className="kb-subtitle">{s.t16}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>14/22</span>
                <span className="kb-body">{s.t14}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>12/18</span>
                <span className="kb-label">{s.t12}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span className="kb-caption" style={{ width: 56 }}>11/16</span>
                <span className="kb-caption">{s.t11}</span>
              </div>
            </div>
          </Card>
        </Section>

        <Section title={s.secButton} desc={s.secButtonDesc}>
          <Card>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <Button icon={<Plus size={14} />}>{s.newTask}</Button>
              <Button variant="tonal" icon={<LayoutGrid size={14} />}>{s.splitView}</Button>
              <Button variant="ghost">{s.cancel}</Button>
              <Button variant="danger">{s.delete}</Button>
              <Button loading>{s.generating}</Button>
              <Button disabled>{s.unavailable}</Button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginTop: 14 }}>
              <Button size="sm" icon={<Check size={13} />}>{s.save}</Button>
              <Button size="sm" variant="tonal">{s.preview}</Button>
              <Button size="sm" variant="ghost" icon={<Copy size={13} />}>{s.copy}</Button>
            </div>
          </Card>
        </Section>

        <Section title={s.secIcon} desc={s.secIconDesc}>
          <Card>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <IconButton label={s.search}><Search size={16} /></IconButton>
              <IconButton label={s.create}><Plus size={16} /></IconButton>
              <IconButton label={s.settings} active><Settings size={16} /></IconButton>
              <IconButton label={s.close}><X size={16} /></IconButton>
              <div style={{ width: 1, height: 20, background: 'var(--kb-line)', margin: '0 8px' }} />
              <Chip>{s.chipDefault}</Chip>
              <Chip tone="accent">{s.chipRunning}</Chip>
              <Chip tone="ok" dot>{s.chipDone}</Chip>
              <Chip tone="warn" dot>{s.chipPending}</Chip>
              <Chip tone="err" dot>{s.chipFailed}</Chip>
            </div>
          </Card>
        </Section>

        <Section title={s.secForm} desc={s.secFormDesc}>
          <Card>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <TextField
                label={s.projectName}
                placeholder={s.projectPlaceholder}
                value={name}
                onChange={(e) => setName(e.target.value)}
                hint={s.projectHint}
              />
              <TextField label={s.clientContact} placeholder={s.clientPlaceholder} error={s.clientError} />
            </div>
          </Card>
        </Section>

        <Section title={s.secNav} desc={s.secNavDesc}>
          <Card>
            <Tabs
              items={[
                { id: 'props', label: s.tabProps },
                { id: 'knowledge', label: s.tabKnowledge },
                { id: 'agents', label: s.tabAgents },
                { id: 'tasks', label: s.tabTasks }
              ]}
              value={tab}
              onChange={setTab}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
              <Segmented
                items={[
                  { id: 'canvas', label: s.viewCanvas, icon: <LayoutGrid size={13} /> },
                  { id: 'list', label: s.viewList, icon: <List size={13} /> },
                  { id: 'board', label: s.viewBoard, icon: <ImageIcon size={13} /> }
                ]}
                value={view}
                onChange={setView}
              />
              <span className="kb-caption">{s.currentView}{view}</span>
            </div>
          </Card>
        </Section>

        <Section title={s.secList} desc={s.secListDesc}>
          <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16 }}>
            <Card>
              <div style={{ display: 'grid', gap: 2 }}>
                <ListRow title={s.viewCanvas} icon={<LayoutGrid size={16} />} active={row === 'canvas'} onClick={() => setRow('canvas')} />
                <ListRow title={s.knowledgeBase} icon={<Search size={16} />} meta="12" active={row === 'knowledge'} onClick={() => setRow('knowledge')} />
                <ListRow title={s.video} icon={<Video size={16} />} meta="3" active={row === 'video'} onClick={() => setRow('video')} />
              </div>
            </Card>
            <Card hover>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 32, height: 32, borderRadius: 8, background: 'var(--kb-accent-soft)',
                  display: 'grid', placeItems: 'center', color: 'var(--kb-accent)'
                }}><ImageIcon size={16} /></div>
                <div style={{ minWidth: 0 }}>
                  <div className="kb-subtitle" style={{ fontSize: 13 }}>{s.keyVisualA}</div>
                  <div className="kb-caption">{s.stillShot}</div>
                </div>
                <Chip tone="ok" dot>{s.chipDone}</Chip>
              </div>
              <div style={{ height: 120, borderRadius: 8, background: 'var(--kb-surface-2)', marginTop: 12 }} />
            </Card>
          </div>
        </Section>

        <Section title={s.secSelect} desc={s.secSelectDesc}>
          <Card>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <Select label={s.modelCapability} defaultValue="image">
                <option value="image">{s.optImage}</option>
                <option value="video">{s.optVideo}</option>
                <option value="edit">{s.optInpaint}</option>
              </Select>
              <Select label={s.outputRatio} defaultValue="16:9" hint={s.ratioHint}>
                <option value="16:9">{s.ratio169}</option>
                <option value="4:3">{s.ratio43}</option>
                <option value="1:1">{s.ratio11}</option>
              </Select>
            </div>
            <div style={{ marginTop: 16 }}>
              <Textarea label={s.sceneDesc} rows={3} placeholder={s.scenePlaceholder} hint={s.sceneHint} />
            </div>
          </Card>
        </Section>

        <Section title={s.secPanel} desc={s.secPanelDesc}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <Panel
              title={s.deliverables}
              actions={<Chip tone="accent">{s.items3}</Chip>}
              footer={<><Button size="sm" variant="tonal">{s.exportLabel}</Button><Button size="sm" variant="ghost">{s.refresh}</Button></>}
              style={{ height: 240 }}
            >
              <div style={{ display: 'grid', gap: 8 }}>
                <div className="kb-body">{s.keyVisualA}</div>
                <div className="kb-caption">{s.stillShotSize}</div>
                <div className="kb-body">{s.keyVisualB}</div>
                <div className="kb-caption">{s.warmLight}</div>
                <div className="kb-body">{s.keyVisualC}</div>
                <div className="kb-caption">{s.duskExterior}</div>
              </div>
            </Panel>
            <Panel title={s.usage} flush>
              <Table compact>
                <thead>
                  <tr><Th>{s.thModel}</Th><Th num>{s.thImages}</Th><Th num>{s.thCredits}</Th></tr>
                </thead>
                <tbody>
                  <tr><Td>{s.rowImageStd}</Td><Td num>128</Td><Td num>256</Td></tr>
                  <tr><Td>{s.rowImageHd}</Td><Td num>42</Td><Td num>168</Td></tr>
                  <tr><Td>{s.rowVideo5s}</Td><Td num>6</Td><Td num>90</Td></tr>
                </tbody>
              </Table>
            </Panel>
          </div>
        </Section>

        <Section title={s.secState} desc={s.secStateDesc}>
          <Card>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
              <Loading label={s.loadingImages} />
              <EmptyState
                icon={<ImageIcon size={20} />}
                title={s.emptyTitle}
                description={s.emptyDesc}
                action={<Button size="sm" variant="tonal">{s.newTaskBtn}</Button>}
              />
              <ErrorState
                title={s.errTitle}
                message={s.errMsg}
                action={<Button size="sm" variant="ghost">{s.retry}</Button>}
              />
            </div>
          </Card>
        </Section>

        <Section title={s.secOverlay} desc={s.secOverlayDesc}>
          <Card>
            <div style={{ display: 'flex', gap: 10 }}>
              <Button variant="tonal" onClick={() => setSheet(true)}>{s.openInspector}</Button>
              <Button variant="ghost" onClick={() => setDialog(true)}>{s.confirmBatch}</Button>
            </div>
          </Card>
        </Section>

        <Section title={s.secSpacing} desc="4 / 8 / 12 / 16 / 24 / 32">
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
        title={s.sheetProps}
        onClose={() => setSheet(false)}
        footer={<Button block>{s.generate}</Button>}
      >
        <div style={{ display: 'grid', gap: 16 }}>
          <TextField label={s.model} value="Gemini 2.5 Pro" readOnly />
          <TextField label={s.ratio} value="16:9" readOnly />
          <div style={{ display: 'flex', gap: 8 }}>
            <Chip tone="accent">{s.refs2}</Chip>
            <Chip>{s.about8s}</Chip>
          </div>
          <p className="kb-caption">{s.sheetHint}</p>
        </div>
      </Sheet>

      <Dialog
        open={dialog}
        title={s.dialogTitle}
        onClose={() => setDialog(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(false)}>{s.cancel}</Button>
            <Button onClick={() => setDialog(false)}>{s.run6}</Button>
          </>
        }
      >
        <p className="kb-body" style={{ marginTop: 0 }}>
          {s.dialogBody}
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <Chip>{s.chipPpt}</Chip>
          <Chip>{s.chipImg}</Chip>
          <Chip>{s.chipHtml}</Chip>
        </div>
      </Dialog>
    </div>
  );
};

export default KitPage;
