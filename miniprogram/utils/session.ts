/**
 * 主密码会话：内存保留 KEK + 30 分钟 TTL
 * 出于安全考虑，绝不持久化
 */

const TTL_MS = 30 * 60 * 1000;

interface SessionState {
  kek: Uint8Array | null;
  expireAt: number;
  /** 用户设定主密码时存储的 salt（base64），需要持久化以便下次解锁 */
  salt: string | null;
}

const state: SessionState = {
  kek: null,
  expireAt: 0,
  salt: null,
};

export function setKek(kek: Uint8Array): void {
  state.kek = kek;
  state.expireAt = Date.now() + TTL_MS;
}

export function getKek(): Uint8Array | null {
  if (!state.kek) return null;
  if (Date.now() > state.expireAt) {
    clearKek();
    return null;
  }
  // 滑动续期
  state.expireAt = Date.now() + TTL_MS;
  return state.kek;
}

export function clearKek(): void {
  if (state.kek) state.kek.fill(0);
  state.kek = null;
  state.expireAt = 0;
}

export function setSalt(saltB64: string): void {
  state.salt = saltB64;
  wx.setStorageSync('lm_salt', saltB64);
}

export function getSalt(): string | null {
  if (state.salt) return state.salt;
  const v = wx.getStorageSync('lm_salt');
  if (typeof v === 'string' && v.length > 0) {
    state.salt = v;
    return v;
  }
  return null;
}

export function isUnlocked(): boolean {
  return getKek() !== null;
}
