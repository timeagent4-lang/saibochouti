import { daysUntil } from '../../utils/schema';
import type { Category } from '../../utils/schema';
import { api, type DocBase, type DueDoc } from '../../utils/api';
import { isUnlocked } from '../../utils/session';
import { startRecord, stopRecord } from '../../utils/recorder';
import { tokenize, matchesQuery } from '../../utils/search';

interface Reminder {
  id: string;
  category: Category;
  icon: string;
  title: string;
  badge: string;
  urgent: boolean;
}

interface Shortcut {
  key: 'credential' | 'account' | 'item' | 'reminder';
  glyph: string;
  label: string;
  color: 'cinnabar' | 'amber' | 'emerald' | 'brass';
  count?: number;
}

interface RecentEntry {
  id: string;
  category: Category;
  title: string;
  hint: string;
  time: string;
  glyph: string;
  color: 'cinnabar' | 'amber' | 'emerald' | 'brass';
}

interface SearchHit {
  id: string;
  category: Category;
  categoryLabel: string;
  glyph: string;
  color: 'cinnabar' | 'amber' | 'emerald';
  title: string;
  hint: string;
  searchKey: string;
}

interface Data {
  greeting: string;
  subGreeting: string;
  lunarLabel: string;
  reminderLead: string;
  reminders: Reminder[];
  shortcuts: Shortcut[];
  recent: RecentEntry[];
  recording: boolean;
  query: string;
  hits: SearchHit[];
}

const SEAL: Record<Category, { glyph: string; color: 'cinnabar' | 'amber' | 'emerald' | 'brass' }> = {
  credential: { glyph: '证', color: 'cinnabar' },
  account:    { glyph: '户', color: 'amber'    },
  item:       { glyph: '物', color: 'emerald'  },
};

const CAT_LABEL: Record<Category, string> = { credential: '证件', account: '账号', item: '物品' };

function buildBadge(days: number | null): string {
  if (days === null) return '';
  if (days <= 0) return '今日';
  if (days === 1) return '明日';
  return `剩 ${days} 天`;
}

function pickGreeting(): { hello: string; suggestion: string } {
  const h = new Date().getHours();
  if (h < 6)  return { hello: '深夜安',   suggestion: '今日宜归整思绪' };
  if (h < 11) return { hello: '早安',     suggestion: '今日宜整理收纳' };
  if (h < 14) return { hello: '午安',     suggestion: '今日宜小憩片刻' };
  if (h < 18) return { hello: '下午好',   suggestion: '今日宜复盘清单' };
  return       { hello: '晚上好',         suggestion: '今日宜归档存档' };
}

function formatDateLabel(): string {
  const d = new Date();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const w = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  return `${m} 月 ${day} 日 · 周${w}`;
}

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

export {};

Page<Data, WechatMiniprogram.IAnyObject>({
  data: {
    greeting: '',
    subGreeting: '',
    lunarLabel: '',
    reminderLead: '',
    reminders: [],
    shortcuts: [],
    recent: [],
    recording: false,
    query: '',
    hits: [],
  },

  /** 三类所有条目的扭平索引，用于内联搜索。refresh 时填充。 */
  __searchIndex: [] as SearchHit[],

  onLoad() {
    const { hello, suggestion } = pickGreeting();
    this.setData({
      greeting: hello,
      subGreeting: suggestion,
      lunarLabel: formatDateLabel(),
    });
  },

  onShow() {
    if (!isUnlocked()) {
      wx.reLaunch({ url: '/pages/master/index?mode=unlock' });
      return;
    }
    void this.refresh();
  },

  async refresh() {
    const [dueR, credR, accR, itemR] = await Promise.all([
      api.dueSoon(14),
      api.list('credential'),
      api.list('account'),
      api.list('item'),
    ]);

    let reminders: Reminder[] = [];
    if (dueR.ok) {
      reminders = dueR.data.items.slice(0, 5).map((d: DueDoc): Reminder => {
        const days = daysUntil(d.dueDate);
        return {
          id: d._id || '',
          category: d._category,
          icon: SEAL[d._category].glyph,
          title: d.title || '(未命名)',
          badge: buildBadge(days),
          urgent: days !== null && days <= 3,
        };
      });
    }

    const credCount = credR.ok ? credR.data.items.length : 0;
    const accCount  = accR.ok  ? accR.data.items.length  : 0;
    const itemCount = itemR.ok ? itemR.data.items.length : 0;

    const shortcuts: Shortcut[] = [
      { key: 'credential', glyph: '证', label: '证 件', color: 'cinnabar', count: credCount },
      { key: 'account',    glyph: '户', label: '账 号', color: 'amber',    count: accCount  },
      { key: 'item',       glyph: '物', label: '物 品', color: 'emerald',  count: itemCount },
      { key: 'reminder',   glyph: '时', label: '提 醒', color: 'brass',    count: reminders.length },
    ];

    // 最近：合并三类的最新条目，按 updatedAt 排序取前 3
    type WithCat = { d: import('../../utils/api').DocBase; cat: Category };
    const merged: WithCat[] = [];
    if (credR.ok) credR.data.items.forEach(d => merged.push({ d, cat: 'credential' }));
    if (accR.ok)  accR.data.items.forEach(d  => merged.push({ d, cat: 'account' }));
    if (itemR.ok) itemR.data.items.forEach(d => merged.push({ d, cat: 'item' }));
    merged.sort((a, b) => (b.d.updatedAt || '').localeCompare(a.d.updatedAt || ''));
    const recent: RecentEntry[] = merged.slice(0, 3).map(({ d, cat }) => ({
      id: d._id || '',
      category: cat,
      title: d.title || '(未命名)',
      hint: (d.plainHints && d.plainHints[0]) || '已加密 · 仅你可见',
      time: fmtRelative(d.updatedAt),
      glyph: SEAL[cat].glyph,
      color: SEAL[cat].color,
    }));

    const lead = reminders.length === 0
      ? '今日清闲 · 无须挂心'
      : `有 ${reminders.length} 件小事，等你处理`;

    // 拼装全量搜索索引（三类合并）
    const idx: SearchHit[] = [];
    const collect = (cat: Category, docs: DocBase[]) => {
      const seal = SEAL[cat];
      for (const d of docs) {
        const title = d.title || '(未命名)';
        const hints = (d.plainHints || []).filter(Boolean);
        idx.push({
          id: d._id || '',
          category: cat,
          categoryLabel: CAT_LABEL[cat],
          glyph: seal.glyph,
          color: seal.color as 'cinnabar' | 'amber' | 'emerald',
          title,
          hint: hints[0] || '已加密 · 仅你可见',
          searchKey: (title + ' ' + hints.join(' ')).toLowerCase(),
        });
      }
    };
    if (credR.ok) collect('credential', credR.data.items);
    if (accR.ok)  collect('account', accR.data.items);
    if (itemR.ok) collect('item', itemR.data.items);
    this.__searchIndex = idx;

    this.setData({ reminders, shortcuts, recent, reminderLead: lead });
    if (this.data.query) this.applySearch();
  },

  applySearch() {
    const tokens = tokenize(this.data.query);
    if (tokens.length === 0) { this.setData({ hits: [] }); return; }
    const hits = (this.__searchIndex as SearchHit[])
      .filter((h: SearchHit) => matchesQuery(h.searchKey, tokens))
      .slice(0, 60);
    this.setData({ hits });
  },

  onQueryInput(e: WechatMiniprogram.Input) {
    this.setData({ query: e.detail.value });
    this.applySearch();
  },

  onQueryClear() {
    this.setData({ query: '', hits: [] });
  },

  onRecordStart() {
    wx.vibrateShort({ type: 'medium' });
    startRecord()
      .then(() => this.setData({ recording: true }))
      .catch((e) => {
        wx.showToast({ title: '录音失败：' + (e.message || ''), icon: 'none' });
        this.setData({ recording: false });
      });
  },
  async onRecordEnd() {
    if (!this.data.recording) return;
    this.setData({ recording: false });
    let tempPath: string | null = null;
    try {
      tempPath = await stopRecord();
    } catch (e) {
      wx.showToast({ title: '录音异常', icon: 'none' });
      return;
    }
    if (!tempPath) return;

    wx.showLoading({ title: '识别中…', mask: true });

    // 上传到云存储
    const ts = Date.now();
    const cloudPath = `asr/${(getApp() as any).globalData?.openid || 'anon'}/${ts}.mp3`;
    let fileID = '';
    try {
      const up = await wx.cloud.uploadFile({ cloudPath, filePath: tempPath });
      fileID = up.fileID;
    } catch (e: any) {
      wx.hideLoading();
      wx.showToast({ title: '上传失败', icon: 'none' });
      return;
    }

    const r = await api.transcribe(fileID);
    wx.hideLoading();
    if (!r.ok) {
      wx.showModal({ title: '识别失败', content: r.message, showCancel: false });
      return;
    }
    const text = (r.data.text || '').trim();
    if (!text) {
      wx.showToast({ title: '没听清，再试一次', icon: 'none' });
      return;
    }
    // 阶段 4 接 LLM；当前先弹出文本预览，可手动编辑后跳到编辑页
    wx.showModal({
      title: '听到了',
      content: text,
      confirmText: '记下来',
      cancelText: '丢弃',
      success: (m) => {
        if (m.confirm) {
          wx.navigateTo({
            url: `/pages/edit/index?category=credential&voice=${encodeURIComponent(text)}`,
          });
        }
      },
    });
  },
  onManualEntry() {
    wx.navigateTo({ url: '/pages/edit/index?category=credential' });
  },
  onOpenList() {
    wx.switchTab({ url: '/pages/list/index' });
  },
  onShortcut(e: WechatMiniprogram.BaseEvent) {
    const key = e.currentTarget.dataset.key as Shortcut['key'];
    if (key === 'reminder') {
      // 提醒入口：跳转到证件 tab（提醒大多在证件/账号里）
      wx.switchTab({ url: '/pages/list/index' });
      return;
    }
    wx.setStorageSync('lm_list_jumpto', key);
    wx.switchTab({ url: '/pages/list/index' });
  },
  onOpenItem(e: WechatMiniprogram.BaseEvent) {
    const id = e.currentTarget.dataset.id as string;
    const cat = e.currentTarget.dataset.cat as Category;
    wx.navigateTo({ url: `/pages/detail/index?id=${id}&category=${cat}` });
  },
  onSearch() {
    // 头部搜索栏已是原生 input，此函数仅防点击外层 wrapper 时出错
  },
  onVoiceSearch() {
    wx.showToast({ title: '长按右下角麦克风说话', icon: 'none' });
  },
  onOpenSettings() {
    wx.navigateTo({ url: '/pages/settings/index' });
  },
});
