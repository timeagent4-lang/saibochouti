import type { Category } from '../../utils/schema';
import { api, type DocBase } from '../../utils/api';
import { decryptField } from '../../utils/crypto';
import { getKek, isUnlocked } from '../../utils/session';
import { toast } from '../../utils/cloud';

interface Field {
  key: string;
  label: string;
  value: string;
  sensitive: boolean;
  revealed: boolean;
  mono: boolean;
}

interface Data {
  id: string;
  category: Category;
  title: string;
  categoryLabel: string;
  categoryGlyph: string;
  fields: Field[];
}

const CAT_LABEL: Record<Category, string> = { credential: '证件', account: '账号', item: '物品' };
const CAT_GLYPH: Record<Category, string> = { credential: '证', account: '户', item: '物' };

function buildFields(doc: DocBase): Field[] {
  return (doc.fields || []).map(f => ({
    key: f.key,
    label: f.label,
    value: f.sensitive ? '' : (f.value || ''),
    sensitive: f.sensitive,
    revealed: !f.sensitive,
    mono: f.sensitive || /number|password|url/.test(f.key),
  }));
}

export {};

Page<Data, WechatMiniprogram.IAnyObject>({
  data: { id: '', category: 'credential', title: '', categoryLabel: '', categoryGlyph: '', fields: [] },

  async onLoad(query: Record<string, string>) {
    if (!isUnlocked()) { wx.reLaunch({ url: '/pages/master/index?mode=unlock' }); return; }
    const id = query.id;
    const category = (query.category as Category) || 'credential';
    if (!id) { toast('参数缺失', true); wx.navigateBack(); return; }

    this.setData({ id, category, categoryLabel: CAT_LABEL[category], categoryGlyph: CAT_GLYPH[category] });

    const r = await api.get(category, id);
    if (!r.ok) { toast(r.message, true); return; }
    this.__doc = r.data.item;
    this.setData({ title: r.data.item.title, fields: buildFields(r.data.item) });
  },

  __doc: null as DocBase | null,

  onToggleReveal(e: WechatMiniprogram.TouchEvent) {
    const idx = Number(e.currentTarget.dataset.idx);
    const doc = this.__doc;
    const fields = this.data.fields.slice();
    const f = fields[idx];
    if (!f) return;

    if (f.revealed) {
      fields[idx] = { ...f, revealed: false, value: '' };
      this.setData({ fields });
      return;
    }
    if (!f.sensitive) {
      fields[idx] = { ...f, revealed: true };
      this.setData({ fields });
      return;
    }
    const kek = getKek();
    if (!kek) { wx.reLaunch({ url: '/pages/master/index?mode=unlock' }); return; }
    const src = doc?.fields.find((x: import('../../utils/api').DocField) => x.key === f.key);
    if (!src || !src.enc) { fields[idx] = { ...f, revealed: true, value: '(空)' }; this.setData({ fields }); return; }
    try {
      const plain = decryptField(src.enc, kek);
      fields[idx] = { ...f, revealed: true, value: plain };
      this.setData({ fields });
    } catch {
      toast('解密失败', true);
    }
  },

  onCopy(e: WechatMiniprogram.TouchEvent) {
    const idx = Number(e.currentTarget.dataset.idx);
    const f = this.data.fields[idx];
    if (!f || !f.revealed || !f.value) return;
    wx.setClipboardData({ data: f.value });
  },

  onEdit() {
    wx.redirectTo({ url: `/pages/edit/index?category=${this.data.category}&id=${this.data.id}` });
  },

  onDelete() {
    wx.showModal({
      title: '确认删除',
      content: '此操作无法撤销',
      confirmColor: '#d94f3a',
      success: async (m) => {
        if (!m.confirm) return;
        const r = await api.remove(this.data.category, this.data.id);
        if (!r.ok) { toast(r.message, true); return; }
        toast('已删除');
        wx.navigateBack();
      },
    });
  },
});
