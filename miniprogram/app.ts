// app.ts - 应用入口
import { api } from './utils/api';
import { setSalt, isUnlocked } from './utils/session';

interface GlobalData {
  envId: string;
  /** 服务器返回的 hasMaster，用于首页判断跳转 */
  hasMaster: boolean;
  /** 当前用户 openid */
  openid: string;
}

App<{ globalData: GlobalData; bootstrap: () => Promise<void> }>({
  globalData: {
    envId: 'cloud1-d4g5cfg7occ7f416c',
    hasMaster: false,
    openid: '',
  },
  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return;
    }
    wx.cloud.init({ env: this.globalData.envId, traceUser: true });
    void this.bootstrap();
  },
  async bootstrap() {
    const r = await api.login();
    if (!r.ok) { console.warn('login failed', r.message); return; }
    this.globalData.hasMaster = r.data.hasMaster;
    this.globalData.openid = r.data.openid;
    if (r.data.salt) setSalt(r.data.salt);
    // 冷启动未解锁 → 跳主密码页
    if (!isUnlocked()) {
      const mode = r.data.hasMaster ? 'unlock' : 'set';
      wx.reLaunch({ url: `/pages/master/index?mode=${mode}` });
    }
  },
});
