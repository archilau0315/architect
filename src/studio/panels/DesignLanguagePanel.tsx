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
import { useStudioUi } from '../ui/theme';
import DesignLanguageColorField from './DesignLanguageColorField';
import {
  DesignLanguage,
  deleteDesignLanguage,
  fetchDesignLanguages,
  resolveDesignLanguage,
  saveDesignLanguage
} from '../api/studioClient';

/** 面板内固定文案，中英各一份 */
const TEXT = {
  zh: {
    title: '设计语言',
    hint: '材质、色彩、表达、规范打包成可继承资产，出图时作为风格约束',
    newLanguage: '新建语言',
    loading: '加载中…',
    loadFailed: '设计语言加载失败',
    errorSuffix: '（新库需先执行 database/p2_design_language.sql）',
    empty: '还没有设计语言。先建一套公司级语言，再给项目建继承它的分支。',
    currentProject: '本项目',
    companyDefaults: '公司默认',
    projectScope: '项目级',
    companyScope: '公司级',
    previewPrompt: '预览提示词',
    edit: '编辑',
    delete: '删除',
    editTitle: '编辑设计语言',
    createTitle: '新建设计语言',
    save: '保存',
    name: '名称',
    namePlaceholder: '例如：湖畔木瓦语言',
    scope: '作用域',
    inherit: '继承',
    noInherit: '不继承',
    inheritCompany: '公司级',
    inheritProject: '本项目',
    inheritEmpty: '暂无可继承的语言：先建一套公司级语言，再给项目建继承它的分支。',
    scopeHint: '项目级只填要覆写的字段，空着的自动继承公司语言；必须/禁止清单取并集。',
    scopeLocked: '项目级要先在左上角选中项目；当前没有打开项目，只能建公司级。',
    materialGroup: '材质与构造',
    materialsLabel: '常用材料',
    materialsPlaceholder: '深色木瓦、石材基座',
    constructionLabel: '构造做法',
    constructionPlaceholder: '木框架 + 外保温',
    detailsLabel: '节点习惯',
    detailsPlaceholder: '檐口不外露挂件',
    paletteGroup: '色彩体系',
    primaryLabel: '主色',
    primaryPlaceholder: '#5F7161',
    secondaryLabel: '辅色',
    secondaryPlaceholder: '#C8A96A',
    neutralLabel: '黑白灰比例',
    neutralPlaceholder: '灰 60% / 白 30% / 黑 10%',
    usageLabel: '用色规则',
    usagePlaceholder: '强调色只做细线',
    paletteHint: '点色板或用取色器即可取色，也可以直接填色号。',
    expressionGroup: '表达习惯',
    compositionLabel: '构图偏好',
    compositionPlaceholder: '低视角、水平延展',
    lightingLabel: '光线',
    lightingPlaceholder: '清晨侧光',
    lensLabel: '镜头',
    lensPlaceholder: '35mm，两点透视',
    densityLabel: '图面密度',
    densityPlaceholder: '低密度，保留天空留白',
    mustLabel: '必须出现（一行一条）',
    mustPlaceholder: '石材基座\n#5F7161',
    neverLabel: '禁止出现（负向清单，一行一条）',
    neverPlaceholder: '大面积高饱和渐变\n假欧式线条',
    rulesLabel: '验收规则（可选，每行：类型: 内容 | 失败提示）',
    rulesPlaceholder: 'contains: 留白 | 缺少留白要求\nnotContains: 假欧式 | 出现禁止元素',
    nameRequired: '请先填写名称',
    saved: '设计语言已保存',
    saveFailed: '保存失败',
    updateFailed: '更新失败',
    emptyPreview: '这套语言还没有填写任何字段，先在「编辑」里补上材质、色彩等要点。',
    previewFailed: '预览失败',
    deleted: '已删除',
    deleteFailed: '删除失败'
  },
  en: {
    title: 'Design language',
    hint: 'Package materials, color, expression and rules into an inheritable asset that constrains generation',
    newLanguage: 'New language',
    loading: 'Loading…',
    loadFailed: 'Failed to load design languages',
    errorSuffix: ' (new installs must run database/p2_design_language.sql first)',
    empty: 'No design languages yet. Start with a company-level language, then create project branches that inherit it.',
    currentProject: 'This project',
    companyDefaults: 'Company defaults',
    projectScope: 'Project',
    companyScope: 'Company',
    previewPrompt: 'Preview prompt',
    edit: 'Edit',
    delete: 'Delete',
    editTitle: 'Edit design language',
    createTitle: 'New design language',
    save: 'Save',
    name: 'Name',
    namePlaceholder: 'e.g. Lakeside shingle language',
    scope: 'Scope',
    inherit: 'Inherits',
    noInherit: 'None',
    inheritCompany: 'Company',
    inheritProject: 'This project',
    inheritEmpty: 'Nothing to inherit yet: create a company language first, then branch project languages from it.',
    scopeHint: 'Project-level entries only need the fields you override; blanks inherit from the company language. Must/never lists are merged.',
    scopeLocked: 'Project scope needs an active project. None is open, so only company scope is available.',
    materialGroup: 'Materials & construction',
    materialsLabel: 'Common materials',
    materialsPlaceholder: 'Dark shingles, stone base',
    constructionLabel: 'Construction',
    constructionPlaceholder: 'Timber frame + exterior insulation',
    detailsLabel: 'Detailing habits',
    detailsPlaceholder: 'No exposed fasteners at the eaves',
    paletteGroup: 'Color palette',
    primaryLabel: 'Primary',
    primaryPlaceholder: '#5F7161',
    secondaryLabel: 'Secondary',
    secondaryPlaceholder: '#C8A96A',
    neutralLabel: 'Neutrals',
    neutralPlaceholder: 'Gray 60% / White 30% / Black 10%',
    usageLabel: 'Color usage',
    usagePlaceholder: 'Accent color only for fine lines',
    paletteHint: 'Pick a swatch or use the color picker; typing a hex code also works.',
    expressionGroup: 'Visual expression',
    compositionLabel: 'Composition',
    compositionPlaceholder: 'Low viewpoint, horizontal spread',
    lightingLabel: 'Lighting',
    lightingPlaceholder: 'Early morning side light',
    lensLabel: 'Lens',
    lensPlaceholder: '35mm, two-point perspective',
    densityLabel: 'Image density',
    densityPlaceholder: 'Low density, keep sky negative space',
    mustLabel: 'Must appear (one per line)',
    mustPlaceholder: 'Stone base\n#5F7161',
    neverLabel: 'Must not appear (negative list, one per line)',
    neverPlaceholder: 'Large high-saturation gradients\nFake European moldings',
    rulesLabel: 'Validation rules (optional; per line: type: value | failure message)',
    rulesPlaceholder: 'contains: negative space | Missing negative space\nnotContains: fake European | Forbidden element present',
    nameRequired: 'Please enter a name first',
    saved: 'Design language saved',
    saveFailed: 'Save failed',
    updateFailed: 'Update failed',
    emptyPreview: 'This language has no fields filled in yet. Open Edit to add materials, colors and other essentials.',
    previewFailed: 'Preview failed',
    deleted: 'Deleted',
    deleteFailed: 'Delete failed'
  }
};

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
  const { lang } = useStudioUi();
  const zh = lang === 'zh';
  const s = TEXT[zh ? 'zh' : 'en'];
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
      setError(err?.message || s.loadFailed);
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

  /** 继承候选：排除自己和自己的下级，避免出现循环继承 */
  const descendantIds = (id?: number) => {
    const blocked = new Set<number>();
    if (!id) return blocked;
    const walk = (parent: number) => {
      items.forEach((item) => {
        if (item.parentId === parent && !blocked.has(item.id)) {
          blocked.add(item.id);
          walk(item.id);
        }
      });
    };
    walk(id);
    return blocked;
  };
  const blocked = descendantIds(form.id);
  const parentPool = items.filter((item) => item.id !== form.id && !blocked.has(item.id));
  const parentCompanies = parentPool.filter((item) => !item.projectId);
  const parentProject = form.scope === 'project' ? parentPool.filter((item) => item.projectId === projectId) : [];
  const parentCount = parentCompanies.length + parentProject.length;
  /** 当前父级不在候选里（比如老数据）时也保留显示，避免下拉变成空白 */
  const detachedParent = form.parentId && !(parentCompanies.concat(parentProject)).some((item) => String(item.id) === form.parentId)
    ? items.find((item) => String(item.id) === form.parentId)
    : undefined;

  const openNew = () => {
    setForm({ ...EMPTY, scope: projectId ? 'project' : 'company', parentId: companies[0] ? String(companies[0].id) : '' });
    setOpen(true);
  };

  /** 切到公司级时，父级不能还是某个项目级语言 */
  const changeScope = (scope: 'company' | 'project') => {
    const picked = items.find((item) => String(item.id) === form.parentId);
    set({ scope, parentId: scope === 'company' && picked?.projectId ? '' : form.parentId });
  };

  const submit = async () => {
    if (!form.name.trim()) {
      onNotify?.(s.nameRequired);
      return;
    }
    setBusy(true);
    try {
      await saveDesignLanguage({
        id: form.id,
        name: form.name.trim(),
        scope: form.scope,
        projectId: form.scope === 'project' ? projectId || null : null,
        parentId: form.parentId ? Number(form.parentId) : null,
        groups: {
          materials: { materials: form.materials, construction: form.construction, details: form.details },
          palette: { primary: form.primary, secondary: form.secondary, neutral: form.neutral, usage: form.usage },
          expression: { composition: form.composition, lighting: form.lighting, lens: form.lens, density: form.density },
          constraints: { must: splitLines(form.must), never: splitLines(form.never) }
        },
        rules: parseRules(form.rulesText)
      });
      setOpen(false);
      onNotify?.(s.saved);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.saveFailed);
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
      onNotify?.(err?.message || s.updateFailed);
    }
  };

  const showPreview = async (item: DesignLanguage) => {
    try {
      const data = await resolveDesignLanguage({ projectId: projectId || null, languageId: item.id });
      setPreview({
        name: item.name,
        text: data.promptPrefix || s.emptyPreview,
        checks: data.checklist.length
      });
    } catch (err: any) {
      onNotify?.(err?.message || s.previewFailed);
    }
  };

  const remove = async (item: DesignLanguage) => {
    if (!window.confirm(zh
      ? `删除设计语言「${item.name}」？继承它的项目会退回只用自己的字段。`
      : `Delete design language "${item.name}"? Projects that inherit it will fall back to their own fields only.`)) return;
    try {
      await deleteDesignLanguage(item.id);
      onNotify?.(s.deleted);
      await load();
    } catch (err: any) {
      onNotify?.(err?.message || s.deleteFailed);
    }
  };

  const Row: React.FC<{ item: DesignLanguage }> = ({ item }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 0', borderTop: '1px solid var(--kb-line)', flexWrap: 'wrap' }}>
      <Chip tone={item.enabled ? 'ok' : 'neutral'} style={{ fontSize: 11 }}>{item.projectId ? s.projectScope : s.companyScope}</Chip>
      <span className="kb-body" style={{ fontSize: 13 }}>{item.name}</span>
      {item.parentId && <span className="kb-caption">{zh ? `继承 #${item.parentId}` : `Inherits #${item.parentId}`}</span>}
      <span className="kb-caption">v{item.version}</span>
      <div style={{ display: 'flex', gap: 2, marginLeft: 'auto' }}>
        <IconButton label={s.previewPrompt} onClick={() => showPreview(item)}><Sparkles size={14} /></IconButton>
        <IconButton label={s.edit} onClick={() => { setForm(toForm(item)); setOpen(true); }}><Pencil size={14} /></IconButton>
        <IconButton label={s.delete} onClick={() => remove(item)}><Trash2 size={14} /></IconButton>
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
        <span className="kb-label">{s.title}</span>
        <Chip>{items.length}</Chip>
        <span className="kb-caption">{s.hint}</span>
        <Button size="sm" variant="ghost" icon={<Plus size={14} />} style={{ marginLeft: 'auto', height: 26 }} onClick={openNew}>
          {s.newLanguage}
        </Button>
      </div>

      {loading && <p className="kb-caption" style={{ margin: 0 }}>{s.loading}</p>}
      {!loading && error && (
        <p className="kb-caption" style={{ margin: 0, color: 'var(--kb-err, #b91c1c)' }}>
          {error}{s.errorSuffix}
        </p>
      )}
      {!loading && !error && items.length === 0 && (
        <p className="kb-caption" style={{ margin: 0 }}>{s.empty}</p>
      )}

      {!loading && current.length > 0 && (
        <>
          <div className="kb-caption" style={{ margin: '6px 0 0' }}>{s.currentProject}</div>
          {current.map((item) => <Row key={item.id} item={item} />)}
        </>
      )}
      {!loading && companies.length > 0 && (
        <>
          <div className="kb-caption" style={{ margin: '10px 0 0' }}>{s.companyDefaults}</div>
          {companies.map((item) => <Row key={item.id} item={item} />)}
        </>
      )}

      <Dialog
        open={open}
        title={form.id ? s.editTitle : s.createTitle}
        onClose={() => { if (!busy) setOpen(false); }}
        footer={<Button onClick={submit} loading={busy}>{s.save}</Button>}
      >
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px 140px', gap: 10 }}>
            <TextField label={s.name} placeholder={s.namePlaceholder} value={form.name} onChange={(e) => set({ name: e.target.value })} />
            <Select label={s.scope} value={form.scope} onChange={(e) => changeScope(e.target.value as 'company' | 'project')}>
              <option value="company">{s.companyScope}</option>
              <option value="project" disabled={!projectId}>{s.projectScope}</option>
            </Select>
            <Select label={s.inherit} value={form.parentId} onChange={(e) => set({ parentId: e.target.value })}>
              <option value="">{s.noInherit}</option>
              {detachedParent && <option value={detachedParent.id}>{detachedParent.name}</option>}
              {parentCompanies.length > 0 && (
                <optgroup label={s.inheritCompany}>
                  {parentCompanies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>
              )}
              {parentProject.length > 0 && (
                <optgroup label={s.inheritProject}>
                  {parentProject.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>
              )}
            </Select>
          </div>
          <p className="kb-caption" style={{ margin: 0 }}>{s.scopeHint}</p>
          {!projectId && <p className="kb-caption" style={{ margin: 0 }}>{s.scopeLocked}</p>}
          {parentCount === 0 && <p className="kb-caption" style={{ margin: 0 }}>{s.inheritEmpty}</p>}

          <div className="kb-label">{s.materialGroup}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            {field(s.materialsLabel, 'materials', s.materialsPlaceholder)}
            {field(s.constructionLabel, 'construction', s.constructionPlaceholder)}
            {field(s.detailsLabel, 'details', s.detailsPlaceholder)}
          </div>

          <div className="kb-label">{s.paletteGroup}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <DesignLanguageColorField label={s.primaryLabel} value={form.primary} placeholder={s.primaryPlaceholder} zh={zh} onChange={(value) => set({ primary: value })} />
            <DesignLanguageColorField label={s.secondaryLabel} value={form.secondary} placeholder={s.secondaryPlaceholder} zh={zh} onChange={(value) => set({ secondary: value })} />
            {field(s.neutralLabel, 'neutral', s.neutralPlaceholder)}
            {field(s.usageLabel, 'usage', s.usagePlaceholder)}
          </div>
          <p className="kb-caption" style={{ margin: 0 }}>{s.paletteHint}</p>

          <div className="kb-label">{s.expressionGroup}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 8 }}>
            {field(s.compositionLabel, 'composition', s.compositionPlaceholder)}
            {field(s.lightingLabel, 'lighting', s.lightingPlaceholder)}
            {field(s.lensLabel, 'lens', s.lensPlaceholder)}
            {field(s.densityLabel, 'density', s.densityPlaceholder)}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Textarea label={s.mustLabel} style={{ height: 64, padding: 8, lineHeight: 1.5, fontSize: 12.5 }} placeholder={s.mustPlaceholder} value={form.must} onChange={(e) => set({ must: e.target.value })} />
            <Textarea label={s.neverLabel} style={{ height: 64, padding: 8, lineHeight: 1.5, fontSize: 12.5 }} placeholder={s.neverPlaceholder} value={form.never} onChange={(e) => set({ never: e.target.value })} />
          </div>

          <Textarea
            label={s.rulesLabel}
            style={{ height: 62, padding: 8, lineHeight: 1.5, fontSize: 12.5 }}
            placeholder={s.rulesPlaceholder}
            value={form.rulesText}
            onChange={(e) => set({ rulesText: e.target.value })}
          />
        </div>
      </Dialog>

      <Dialog open={Boolean(preview)} title={zh ? `提示词前缀预览 · ${preview?.name || ''}` : `Prompt prefix preview · ${preview?.name || ''}`} onClose={() => setPreview(null)}>
        <div style={{ display: 'grid', gap: 8 }}>
          <p className="kb-caption" style={{ margin: 0 }}>
            {zh
              ? `下面这段会作为【风格与设计语言】拼进出图提示词；验收规则 ${preview?.checks || 0} 条。`
              : `The block below is appended to the generation prompt as [Style & design language]; ${preview?.checks || 0} validation rule(s).`}
          </p>
          <pre className="kb-body" style={{ margin: 0, padding: 10, borderRadius: 8, background: 'var(--kb-surface-2)', fontSize: 12.5, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
            {preview?.text}
          </pre>
        </div>
      </Dialog>
    </Card>
  );
};

export default DesignLanguagePanel;
