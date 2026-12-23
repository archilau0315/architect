import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Chip from '../../ui/Chip';
import Dialog from '../../ui/Dialog';
import IconButton from '../../ui/IconButton';
import Select from '../../ui/Select';
import Textarea from '../../ui/Textarea';
import TextField from '../../ui/TextField';
import {
  DesignLanguage,
  deleteDesignLanguage,
  fetchDesignLanguages,
  resolveDesignLanguage,
  saveDesignLanguage
} from '../api/studioClient';

/** 表单：四类字段拆成单行文本，清单类字段一行一条 */
interface Form {
  id?: number;
  name: string;
  scope: 'company' | 'project';
  parentId: string;
  materials: string;
  construction: string;
  details: string;
  primary: string;
  secondary: string;
  neutral: string;
  usage: string;
  composition: string;
  lighting: string;
  lens: string;
  density: string;
  must: string;
  never: string;
  rulesText: string;
}

const EMPTY: Form = {
  name: '', scope: 'company', parentId: '',
  materials: '', construction: '', details: '',
  primary: '', secondary: '', neutral: '', usage: '',
  composition: '', lighting: '', lens: '', density: '',
  must: '', never: '', rulesText: ''
};

const splitLines = (value: string) => String(value || '').split(/\n+/).map((item) => item.trim()).filter(Boolean);
const joinLines = (value?: string[] | string) => (Array.isArray(value) ? value.join('\n') : String(value || ''));

/** 与后端 rules 同一形态：contains/notContains/regex/min + 失败提示 */
const parseRules = (text: string) => splitLines(text)
  .map((line) => {
    const m = line.match(/^(contains|notContains|regex|min)\s*[:：]\s*(.*?)(?:\s*\|\s*(.*))?$/);
    if (!m) return null;
    return { type: m[1], value: m[1] === 'min' ? Number(m[2]) : m[2].trim(), message: (m[3] || '').trim() };
  })
  .filter(Boolean) as Array<{ type: string; value: string | number; message?: string }>;

const toForm = (item: DesignLanguage): Form => ({
  id: item.id,
  name: item.name,
  scope: item.scope,
  parentId: item.parentId ? String(item.parentId) : '',
  materials: item.groups.materials?.materials || '',
  construction: item.groups.materials?.construction || '',
  details: item.groups.materials?.details || '',
  primary: item.groups.palette?.primary || '',
  secondary: item.groups.palette?.secondary || '',
  neutral: item.groups.palette?.neutral || '',
  usage: item.groups.palette?.usage || '',
  composition: item.groups.expression?.composition || '',
  lighting: item.groups.expression?.lighting || '',
  lens: item.groups.expression?.lens || '',
  density: item.groups.expression?.density || '',
  must: joinLines(item.groups.constraints?.must),
  never: joinLines(item.groups.constraints?.never),
  rulesText: joinLines((item.rules || []).map((rule) => `${rule.type}: ${rule.value}${rule.message ? ` | ${rule.message}` : ''}`))
});

/** 设计语言库：公司级打底 + 项目级覆写，保存后可在出图时作为风格约束 */
const DesignLanguagePanel: React.FC<{ projectId?: number | null; onNotify?: (msg: string) => void }> = ({ projectId, onNotify }) => {
  const [items, setItems] = useState<DesignLanguage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ name: string; text: string; checks: number } | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await fetchDesignLanguages(projectId || null));
    } catch (err: any) {
      setError(err?.message || '设计语言加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const companies = items.filter((item) => item.scope === 'company' || !item.projectId);
  const current = items.filter((item) => item.projectId && projectId && item.projectId === projectId);
  const set = (patch: Partial<Form>) => setForm((prev) => ({ ...prev, ...patch }));

  const openNew = () => {
    setForm({ ...EMPTY, scope: projectId ? 'project' : 'company', parentId: companies[0] ? String(companies[0].id) : '' });
    setOpen(true);
  };

  const submit = async () => {
    if (!form.name.trim()) {
      onNotify?.('请先填写名称');
      return;
    }
    setBusy(true);
    try {
      await saveDesignLanguage({
        id: form.id,
        name: form.name.trim(),
        scope: form.scope,
        projectId: form.scope === 'project' ? projectId || null : null,
        parentId: form.scope === 'project' && form.parentId ? Number(form.parentId) : null,
        groups: {
          materials: { materials: form.materials, construction: form.construction, details: form.details },
          palette: { primary: form.primary, secondary: form.secondary, neutral: form.neutral, usage: form.usage },
          expression: { composition: form.composition, lighting: form.lighting, lens: form.lens, density: form.density },
          constraints: { must: splitLines(form.must), never: splitLines(form.never) }
        },
        rules: parseRules(form.rulesText)
      });
      setOpen(false);
      onNotify?.('设计语言已保存');
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '保存失败');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (item: DesignLanguage) => {
    try {
      await saveDesignLanguage({
        id: item.id,
        name: item.name,
        scope: item.scope,
        projectId: item.projectId,
        parentId: item.parentId,
        enabled: !item.enabled,
        groups: item.groups,
        rules: item.rules
      });
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '更新失败');
    }
  };

  const showPreview = async (item: DesignLanguage) => {
    try {
      const data = await resolveDesignLanguage({ projectId: projectId || null, languageId: item.id });
      setPreview({
        name: item.name,
        text: data.promptPrefix || '这套语言还没有填写任何字段，先在「编辑」里补上材质、色彩等要点。',
        checks: data.checklist.length
      });
    } catch (err: any) {
      onNotify?.(err?.message || '预览失败');
    }
  };

  const remove = async (item: DesignLanguage) => {
    if (!window.confirm(`删除设计语言「${item.name}」？继承它的项目会退回只用自己的字段。`)) return;
    try {
      await deleteDesignLanguage(item.id);
      onNotify?.('已删除');
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || '删除失败');
    }
  };

  const Row: React.FC<{ item: DesignLanguage }> = ({ item }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
      <Chip tone={item.enabled ? 'ok' : 'neutral'} style={{ fontSize: 11 }}>{item.projectId ? '项目级' : '公司级'}</Chip>
      <span className="kb-body" style={{ fontSize: 13 }}>{item.name}</span>
      {item.parentId && <span className="kb-caption">继承 #{item.parentId}</span>}
      <span className="kb-caption">v{item.version}</span>
      <div style={{ display: 'flex', gap: 2, marginLeft: 'auto' }}>
        <IconButton label="预览提示词" onClick={() => showPreview(item)}><Sparkles size={14} /></IconButton>
        <IconButton label="编辑" onClick={() => { setForm(toForm(item)); setOpen(true); }}><Pencil size={14} /></IconButton>
        <IconButton label="删除" onClick={() => remove(item)}><Trash2 size={14} /></IconButton>
      </div>
      <button
        role="switch"
        aria-checked={item.enabled}
        onClick={() => toggle(item)}
        style={{
          width: 36, height: 20, borderRadius: 999, border: 0, cursor: 'pointer', position: 'relative',
          background: item.enabled ? 'var(--kb-accent)' : 'var(--kb-surface-3)'
        }}
      >
        <span style={{
          position: 'absolute', top: 2, left: item.enabled ? 18 : 2, width: 16, height: 16,
          borderRadius: '50%', background: '#fff', transition: 'left 160ms'
        }} />
      </button>
    </div>
  );

  const field = (label: string, key: keyof Form, placeholder: string) => (
    <Textarea
      label={label}
      style={{ height: 56, padding: 8, resize: 'vertical', lineHeight: 1.5, fontSize: 12.5 }}
      placeholder={placeholder}
      value={String(form[key] || '')}
      onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)}
    />
  );

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
        <span className="kb-label">设计语言</span>
        <Chip>{items.length}</Chip>
        <span className="kb-caption">材质、色彩、表达、规范打包成可继承资产，出图时作为风格约束</span>
        <Button size="sm" variant="ghost" icon={<Plus size={14} />} style={{ marginLeft: 'auto', height: 26 }} onClick={openNew}>
          新建语言
        </Button>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>加载中…</p>}
      {!loading && error && (
        <p className="kb-caption" style={{ margin: 0, color: 'var(--kb-err, #b91c1c)' }}>
          {error}（新库需先执行 database/p2_design_language.sql）
        </p>
      )}
      {!loading && !error && items.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>还没有设计语言。先建一套公司级语言，再给项目建继承它的分支。</p>
      )}

      {!loading && current.length > 0 && (
        <>
          <div className="kb-caption" style={{ margin: '6px 0 0' }}>本项目</div>
          {current.map((item) => <Row key={item.id} item={item} />)}
        </>
      )}
      {!loading && companies.length > 0 && (
        <>
          <div className="kb-caption" style={{ margin: '10px 0 0' }}>公司默认</div>
          {companies.map((item) => <Row key={item.id} item={item} />)}
        </>
      )}

      <Dialog
        open={open}
        title={form.id ? '编辑设计语言' : '新建设计语言'}
        onClose={() => { if (!busy) setOpen(false); }}
        footer={<Button onClick={submit} loading={busy}>保存</Button>}
      >
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px 140px', gap: 10 }}>
            <TextField label="名称" placeholder="例如：湖畔木瓦语言" value={form.name} onChange={(e) => set({ name: e.target.value })} />
            <Select label="作用域" value={form.scope} onChange={(e) => set({ scope: e.target.value as 'company' | 'project' })}>
              <option value="company">公司级</option>
              <option value="project" disabled={!projectId}>项目级</option>
            </Select>
            <Select label="继承" value={form.parentId} onChange={(e) => set({ parentId: e.target.value })} disabled={form.scope !== 'project'}>
              <option value="">不继承</option>
              {companies.filter((item) => item.id !== form.id).map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </Select>
          </div>
          <p className="kb-caption" style={{ margin: 0 }}>项目级只填要覆写的字段，空着的自动继承公司语言；必须/禁止清单取并集。</p>

          <div className="kb-label">材质与构造</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            {field('常用材料', 'materials', '深色木瓦、石材基座')}
            {field('构造做法', 'construction', '木框架 + 外保温')}
            {field('节点习惯', 'details', '檐口不外露挂件')}
          </div>

          <div className="kb-label">色彩体系</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8 }}>
            {field('主色', 'primary', '#5F7161')}
            {field('辅色', 'secondary', '#C8A96A')}
            {field('黑白灰', 'neutral', '灰 60% / 白 30%')}
            {field('用色规则', 'usage', '强调色只做细线')}
          </div>

          <div className="kb-label">表达习惯</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8 }}>
            {field('构图偏好', 'composition', '低视角、水平延展')}
            {field('光线', 'lighting', '清晨侧光')}
            {field('镜头', 'lens', '35mm，两点透视')}
            {field('图面密度', 'density', '低密度，保留天空留白')}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Textarea label="必须出现（一行一条）" style={{ height: 64, padding: 8, lineHeight: 1.5, fontSize: 12.5 }} placeholder={'石材基座\n#5F7161'} value={form.must} onChange={(e) => set({ must: e.target.value })} />
            <Textarea label="禁止出现（负向清单，一行一条）" style={{ height: 64, padding: 8, lineHeight: 1.5, fontSize: 12.5 }} placeholder={'大面积高饱和渐变\n假欧式线条'} value={form.never} onChange={(e) => set({ never: e.target.value })} />
          </div>

          <Textarea
            label="验收规则（可选，每行：类型: 内容 | 失败提示）"
            style={{ height: 62, padding: 8, lineHeight: 1.5, fontSize: 12.5 }}
            placeholder={'contains: 留白 | 缺少留白要求\nnotContains: 假欧式 | 出现禁止元素'}
            value={form.rulesText}
            onChange={(e) => set({ rulesText: e.target.value })}
          />
        </div>
      </Dialog>

      <Dialog open={Boolean(preview)} title={`提示词前缀预览 · ${preview?.name || ''}`} onClose={() => setPreview(null)}>
        <div style={{ display: 'grid', gap: 8 }}>
          <p className="kb-caption" style={{ margin: 0 }}>下面这段会作为【风格与设计语言】拼进出图提示词；验收规则 {preview?.checks || 0} 条。</p>
          <pre className="kb-body" style={{ margin: 0, padding: 10, borderRadius: 8, background: 'var(--kb-surface-2)', fontSize: 12.5, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
            {preview?.text}
          </pre>
        </div>
      </Dialog>
    </Card>
  );
};

export default DesignLanguagePanel;
