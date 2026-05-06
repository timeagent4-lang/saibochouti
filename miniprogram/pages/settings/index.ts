import { api } from '../../utils/api';
import { isUnlocked } from '../../utils/session';

interface Counts { credential: number; account: number; item: number; total: number }

interface Data {
  counts: Counts;
  version: string;
}

export {};

Page<Data, WechatMiniprogram.IAnyObject>({
  data: {
    counts: { credential: 0, account: 0, item: 0, total: 0 },
    version: '0.5.0',
  },

  onShow() {
    if (!isUnlocked()) { wx.reLaunch({ url: '/pages/master/index?mode=unlock' }); return; }
    void this.refresh();
  },

  async refresh() {
    const [c, a, i] = await Promise.all([
      api.list('credential'),
      api.list('account'),
      api.list('item'),
    ]);
    const counts: Counts = {
      credential: c.ok ? c.data.items.length : 0,
      account:    a.ok ? a.data.items.length : 0,
      item:       i.ok ? i.data.items.length : 0,
      total: 0,
    };
    counts.total = counts.credential + counts.account + counts.item;
    this.setData({ counts });
  },

  onPrivacy() {
    wx.navigateTo({ url: '/pages/privacy/index' });
  },

  onResetMaster() {
    wx.navigateTo({ url: '/pages/master/index?mode=unlock' });
  },

  onAbout() {
    wx.showModal({
      title: '生活手账 v' + this.data.version,
      content: '语音 → 自动归类 → 端到端加密\n你的私事，仅你能看到。',
      showCancel: false,
    });
  },
});
