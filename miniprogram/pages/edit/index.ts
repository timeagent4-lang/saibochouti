import type { Category, FieldDef } from '../../utils/schema';
import { SCHEMAS } from '../../utils/schema';
import { api, type DocBase, type DocField } from '../../utils/api';
import { encryptField, decryptField } from '../../utils/crypto';
import { getKek, isUnlocked } from '../../utils/session';
import { toast } from '../../utils/cloud';

interface FormField extends FieldDef { value: string }

interface Data {
  id: string;
  category: Category;
  categoryLabel: string;
  categoryGlyph: string;
  categoryColor: 'cinnabar' | 'amber' | 'emerald' | 'brass';
  categories: { key: Category; label: string }[];
  title: string;
  fields: FormField[];
  dueDate: string;
  error: string;
  loading: boolean;
}

const CAT_LOOK: Record<Category, { glyph: string; color: Data['categoryColor'] }> = {
  credential: { glyph: '证', color: 'cinnabar' },
  account:    { glyph: '户', color: 'amber'    },
  item:       { glyph: '物', color: 'emerald'  },
};

function buildFields(category: Category, existing?: DocField[]): FormField[] {
  const map = new Map<string, DocField>();
  (existing || []).forEach(f => map.set(f.key, f));
  return SCHEMAS[category].fields.map<FormField>(def => ({ ...def, value: '' }))
    .map(f => {
      const ex = map.get(f.key);
      if (!ex) return f;
      if (!f.sensitive && typeof ex.value === 'string') return { ...f, value: ex.value };
      return f; // 敏感字段在 onLoad 中异步解密填充
    });
}

// 从表单字段中派生 title：优先取主字段（name/service），退化为首个非空非敏感字段
function deriveTitle(category: Category, fields: FormField[]): string {
  const primaryKey: Record<Category, string> = {
    credential: 'name',
    account: 'service',
    item: 'name',
  };
  const pk = primaryKey[category];
  const primary = fields.find(f => f.key === pk && f.value && f.value.trim());
  if (primary) return primary.value.trim();
  const fallback = fields.find(f => !f.sensitive && f.value && f.value.trim());
  if (fallback) return fallback.value.trim();
  return '未命名';
}

export {};

Page<Data, WechatMiniprogram.IAnyObject>({
  data: {
    id: '',
    category: 'credential',
    categoryLabel: SCHEMAS.credential.label,
    categoryGlyph: CAT_LOOK.credential.glyph,
    categoryColor: CAT_LOOK.credential.color,
    categories: [
      { key: 'credential', label: '证 件' },
      { key: 'account',    label: '账 号' },
      { key: 'item',       label: '物 品' },
    ],
    title: '',
    fields: buildFields('credential'),
    dueDate: '',
    error: '',
    loading: false,
  },

  async onLoad(query: Record<string, string>) {
    if (!isUnlocked()) {
      wx.reLaunch({ url: '/pages/master/index?mode=unlock' });
      return;
    }
    const category = (query.category as Category) || 'credential';
    const id = query.id || '';
    this.applyCategory(category);
    if (id) {
      this.setData({ id });
      const r = await api.get(category, id);
      if (!r.ok) { this.setData({ error: r.message }); return; }
      const item = r.data.item;
      const formFields = buildFields(category, item.fields);
      // 解密敏感字段
      const kek = getKek();
      if (kek) {
        for (let i = 0; i < formFields.length; i++) {
          const f = formFields[i];
          const src = (item.fields || []).find(x => x.key === f.key);
          if (f.sensitive && src && src.enc) {
            try { formFields[i] = { ...f, value: decryptField(src.enc, kek) }; }
            catch { formFields[i] = { ...f, value: '' }; }
          }
        }
      }
      this.setData({ title: item.title || '', fields: formFields, dueDate: item.dueDate || '' });
    } else if (query.voice) {
      const text = decodeURIComponent(query.voice);
      // 阶段 4：调 LLM 抽取结构化字段
      await this.extractFromVoice(text);
    }
  },

  async extractFromVoice(text: string) {
    this.setData({ loading: true });
    try {
      const r = await api.extract(text);
      if (!r.ok) {
        wx.showToast({ icon: 'none', title: '智能识别失败：' + r.message });
        return;
      }
      const { category, fields, confidence } = r.data;
      // 低置信度：仅提示手动选类，不变更表单
      if (!category || confidence < 0.4) {
        wx.showToast({ icon: 'none', title: '请手动选择类别' });
        return;
      }
      // 切到识别出的类目
      this.applyCategory(category);
      // 回填字段
      const merged = this.data.fields.map(f => ({
        ...f,
        value: typeof fields[f.key] === 'string' ? fields[f.key] : f.value,
      }));
      this.setData({ fields: merged });
      if (confidence < 0.7) {
        wx.showToast({ icon: 'none', title: '已自动填充，请核对' });
      }
    } catch (e: any) {
      wx.showToast({ icon: 'none', title: '识别异常：' + (e && e.message || e) });
    } finally {
      this.setData({ loading: false });
    }
  },

  applyCategory(category: Category) {
    const look = CAT_LOOK[category];
    this.setData({
      category,
      categoryLabel: SCHEMAS[category].label,
      categoryGlyph: look.glyph,
      categoryColor: look.color,
      fields: buildFields(category),
    });
  },

  onPickCategory(e: WechatMiniprogram.TouchEvent) {
    if (this.data.id) return; // 已有记录不允许换类
    const key = e.currentTarget.dataset.key as Category;
    this.applyCategory(key);
  },

  onInputTitle(e: WechatMiniprogram.Input) { this.setData({ title: e.detail.value, error: '' }); },

  onInputField(e: WechatMiniprogram.Input) {
    const key = e.currentTarget.dataset.key as string;
    const fields = this.data.fields.map(f => f.key === key ? { ...f, value: e.detail.value } : f);
    this.setData({ fields, error: '' });
  },

  onPickDue(e: WechatMiniprogram.PickerChange) {
    this.setData({ dueDate: String(e.detail.value) });
  },
  onClearDue() { this.setData({ dueDate: '' }); },

  onCancel() { wx.navigateBack({ delta: 1 }).catch(() => wx.switchTab({ url: '/pages/index/index' })); },

  async onSubmit() {
    const { fields, category, dueDate, id } = this.data;
    const title = deriveTitle(category, fields);
    if (title === '未命名') { this.setData({ error: '请至少填写一个字段' }); return; }
    const kek = getKek();
    if (!kek) {
      wx.reLaunch({ url: '/pages/master/index?mode=unlock' });
      return;
    }

    this.setData({ loading: true });
    try {
      const docFields: DocField[] = fields.map(f => {
        const base: DocField = { key: f.key, label: f.label, sensitive: f.sensitive };
        if (!f.value) return base;
        if (f.sensitive) base.enc = encryptField(f.value, kek);
        else             base.value = f.value;
        return base;
      });

      const plainHints = fields
        .filter(f => !f.sensitive && f.value)
        .map(f => f.value)
        .slice(0, 3);

      const doc: DocBase = {
        title,
        fields: docFields,
        plainHints,
      };
      if (dueDate) doc.dueDate = dueDate;

      const r = id
        ? await api.update(category, id, doc)
        : await api.create(category, doc);
      if (!r.ok) { this.setData({ error: r.message }); return; }
      toast(id ? '已保存' : '已存档');
      // 写入下次档案页要切到的 tab
      wx.setStorageSync('lm_list_jumpto', category);
      // tabBar 页面只能用 switchTab
      wx.switchTab({ url: '/pages/list/index' });
    } finally {
      this.setData({ loading: false });
    }
  },
});
