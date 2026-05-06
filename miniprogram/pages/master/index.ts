import { api } from '../../utils/api';
import { deriveKey, newSalt, bytesToBase64, base64ToBytes } from '../../utils/crypto';
import { setKek, setSalt } from '../../utils/session';
import { toast } from '../../utils/cloud';

interface Data {
  mode: 'set' | 'unlock';
  pwd: string;
  pwd2: string;
  error: string;
  loading: boolean;
}

export {};

Page<Data, WechatMiniprogram.IAnyObject>({
  data: { mode: 'set', pwd: '', pwd2: '', error: '', loading: false },

  onLoad(query: Record<string, string>) {
    const mode = (query.mode === 'unlock' ? 'unlock' : 'set');
    this.setData({ mode });
  },

  onInputPwd(e: WechatMiniprogram.Input)  { this.setData({ pwd:  e.detail.value, error: '' }); },
  onInputPwd2(e: WechatMiniprogram.Input) { this.setData({ pwd2: e.detail.value, error: '' }); },

  onForgot() {
    wx.showModal({
      title: '重置主密码？',
      content: '重置会删除你在云端的所有加密档案（证件/账号/物品），因为旧密码丢失后这些数据无人能解。确认重置吗？',
      confirmText: '确认重置',
      confirmColor: '#d94f3a',
      cancelText: '取消',
      success: async (res) => {
        if (!res.confirm) return;
        this.setData({ loading: true, error: '' });
        const r = await api.resetMaster();
        this.setData({ loading: false });
        if (!r.ok) { this.setData({ error: '重置失败：' + r.message }); return; }
        wx.removeStorageSync('lm_salt');
        wx.showToast({ title: '已重置，请重新设立', icon: 'success' });
        setTimeout(() => wx.redirectTo({ url: '/pages/master/index?mode=set' }), 600);
      },
    });
  },

  async onSubmit() {
    const { mode, pwd, pwd2 } = this.data;
    if (pwd.length < 8) { this.setData({ error: '密码至少 8 位' }); return; }
    if (mode === 'set' && pwd !== pwd2) { this.setData({ error: '两次输入不一致' }); return; }

    this.setData({ loading: true });
    try {
      if (mode === 'set') {
        const salt = newSalt();
        const { kek, verifier } = deriveKey(pwd, salt);
        const saltB64 = bytesToBase64(salt);
        const verB64  = bytesToBase64(verifier);
        const r = await api.setMaster(saltB64, verB64);
        if (!r.ok) { this.setData({ error: r.message }); return; }
        setSalt(saltB64);
        setKek(kek);
        toast('已设立');
      } else {
        const r0 = await api.login();
        if (!r0.ok) { this.setData({ error: '服务端异常：' + r0.message }); return; }
        if (!r0.data.hasMaster || !r0.data.salt) {
          // 云端确认未设过，直接跳去设立模式
          wx.redirectTo({ url: '/pages/master/index?mode=set' });
          return;
        }
        const salt = base64ToBytes(r0.data.salt);
        const { kek, verifier } = deriveKey(pwd, salt);
        const verB64 = bytesToBase64(verifier);
        const r = await api.verifyMaster(verB64);
        if (!r.ok) { this.setData({ error: '校验异常：' + r.message }); kek.fill(0); verifier.fill(0); return; }
        if (!r.data.valid) {
          this.setData({ error: '密码不对' });
          kek.fill(0); verifier.fill(0);
          return;
        }
        setSalt(r0.data.salt);
        setKek(kek);
        toast('已解锁');
      }
      // 跳到首页
      wx.switchTab({ url: '/pages/index/index' });
    } finally {
      this.setData({ loading: false });
    }
  },
});
