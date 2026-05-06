import type { Category } from '../../utils/schema';
import { daysUntil } from '../../utils/schema';
import { api, type DocBase } from '../../utils/api';
import { isUnlocked } from '../../utils/session';
import { tokenize, matchesQuery } from '../../utils/search';

interface Item {
  id: string;
  category: Category;
  title: string;
  hint: string;
  /** 用于搜索匹配（小写）：title + 全部 plainHints 拼接 */
  searchKey: string;
  updatedAt: string;
  dueDate?: string;
  dueLabel?: string;
  dueUrgent?: boolean;
  glyph: string;
  color: 'cinnabar' | 'amber' | 'emerald' | 'brass';
}

interface Data {
  active: Category;
  activeLabel: string;
  tabs: { key: Category; label: string }[];
  items: Item[];
  shown: Item[];
  query: string;
  loading: boolean;
}

const SEAL_BY_CAT: Record<Category, { glyph: string; color: 'cinnabar' | 'amber' | 'emerald' | 'brass' }> = {
  credential: { glyph: '证', color: 'cinnabar' },
  account:    { glyph: '户', color: 'amber'    },
  item:       { glyph: '物', color: 'emerald'  },
};

const CAT_LABEL: Record<Category, string> = {
  credential: '证 件',
  account: '账 号',
  item: '物 品',
};

function fmtRelative(iso?: string): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  const diff = Date.now() - t;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

function decorate(category: Category, docs: DocBase[]): Item[] {
  const seal = SEAL_BY_CAT[category];
  return docs.map(d => {
    const days = daysUntil(d.dueDate);
    const title = d.title || '(未命名)';
    const hints = (d.plainHints || []).filter(Boolean);
    const item: Item = {
      id: d._id || '',
      category,
      title,
      hint: hints[0] || '已加密 · 仅你可见',
      searchKey: (title + ' ' + hints.join(' ')).toLowerCase(),
      updatedAt: fmtRelative(d.updatedAt) || fmtRelative(d.createdAt),
      dueDate: d.dueDate,
      glyph: seal.glyph,
      color: seal.color,
    };
    if (days !== null) {
      item.dueLabel = days <= 0 ? '今日到期' : days === 1 ? '明日到期' : `剩 ${days} 天`;
      item.dueUrgent = days <= 7;
    }
    return item;
  });
}

export {};

Page<Data, WechatMiniprogram.IAnyObject>({
  data: {
    active: 'credential',
    activeLabel: CAT_LABEL.credential,
    tabs: [
      { key: 'credential', label: '证件' },
      { key: 'account',    label: '账号' },
      { key: 'item',       label: '物品' },
    ],
    items: [],
    shown: [],
    query: '',
    loading: false,
  },

  applyFilter() {
    const tokens = tokenize(this.data.query);
    if (tokens.length === 0) { this.setData({ shown: this.data.items }); return; }
    const shown = this.data.items.filter(it => matchesQuery(it.searchKey, tokens));
    this.setData({ shown });
  },

  onQueryInput(e: WechatMiniprogram.Input) {
    this.setData({ query: e.detail.value });
    this.applyFilter();
  },

  onQueryClear() {
    this.setData({ query: '' });
    this.applyFilter();
  },

  onShow() {
    if (!isUnlocked()) {
      wx.reLaunch({ url: '/pages/master/index?mode=unlock' });
      return;
    }
    // 编辑页保存后通过 storage 传递目标 tab
    const jumpto = wx.getStorageSync('lm_list_jumpto') as Category | '';
    if (jumpto && CAT_LABEL[jumpto]) {
      wx.removeStorageSync('lm_list_jumpto');
      this.setData({ active: jumpto, activeLabel: CAT_LABEL[jumpto], items: [], shown: [] });
    }
    void this.refresh();
  },

  onLoad(query: Record<string, string>) {
    const cat = query.category as Category;
    if (cat && CAT_LABEL[cat]) {
      this.setData({ active: cat, activeLabel: CAT_LABEL[cat] });
    }
  },

  async refresh() {
    this.setData({ loading: true });
    const r = await api.list(this.data.active);
    this.setData({ loading: false });
    if (!r.ok) { wx.showToast({ title: r.message, icon: 'none' }); return; }
    this.setData({ items: decorate(this.data.active, r.data.items) });
    this.applyFilter();
  },

  onSwitchTab(e: WechatMiniprogram.TouchEvent) {
    const key = e.currentTarget.dataset.key as Category;
    this.setData({ active: key, activeLabel: CAT_LABEL[key], items: [], shown: [], query: '' });
    void this.refresh();
  },

  onOpen(e: WechatMiniprogram.TouchEvent) {
    const id = e.currentTarget.dataset.id as string;
    wx.navigateTo({ url: `/pages/detail/index?id=${id}&category=${this.data.active}` });
  },

  onAdd() {
    wx.navigateTo({ url: `/pages/edit/index?category=${this.data.active}` });
  },
});
