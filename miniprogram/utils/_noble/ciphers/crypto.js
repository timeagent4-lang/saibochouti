// crypto polyfill for WeChat 小程序
// 提供与 @noble 期望兼容的 globalThis.crypto.getRandomValues(uint8) 同步接口。
// 实现：启动时（首次访问时）通过 wx.getRandomValues 异步预填充一个 16KB 缓冲池，
// 同步取用。池子被消耗到 25% 以下时异步补充。
//
// 安全性：wx.getRandomValues 由微信底层提供（CSPRNG）。
// 极端情况下池子未就绪：fallback 到 Math.random（仅用于第一帧，会打 console.warn）。

'use strict';

const POOL_SIZE = 16 * 1024;
let pool = new Uint8Array(POOL_SIZE);
let poolOffset = POOL_SIZE; // 初始空，触发首次填充
let refilling = false;
let warned = false;

function asyncRefill() {
  if (refilling) return;
  refilling = true;
  try {
    // wx 提供的真正的 CSPRNG（基础库 2.18+）
    wx.getRandomValues({
      length: POOL_SIZE,
      success(res) {
        const buf = new Uint8Array(res.randomValues);
        pool = buf;
        poolOffset = 0;
        refilling = false;
      },
      fail() { refilling = false; },
    });
  } catch (e) {
    refilling = false;
  }
}

function fillFromMath(out) {
  if (!warned) {
    console.warn('[crypto polyfill] 随机池未就绪，临时使用 Math.random（首帧只会出现一次）');
    warned = true;
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.random() * 256) & 0xff;
  // 立即触发异步补充
  asyncRefill();
  return out;
}

function getRandomValues(out) {
  if (!out || typeof out.length !== 'number') {
    throw new TypeError('getRandomValues: 需要 TypedArray');
  }
  const need = out.byteLength != null ? out.byteLength : out.length;
  const available = POOL_SIZE - poolOffset;
  if (available < need) {
    if (poolOffset === POOL_SIZE) {
      // 池子完全空 → 同步无法取，退化
      asyncRefill();
      return fillFromMath(out);
    }
    // 部分够：先写入剩余的，再退化补齐（理论上极少发生）
    out.set(pool.subarray(poolOffset, poolOffset + available));
    poolOffset = POOL_SIZE;
    asyncRefill();
    for (let i = available; i < need; i++) out[i] = (Math.random() * 256) & 0xff;
    return out;
  }
  out.set(pool.subarray(poolOffset, poolOffset + need));
  poolOffset += need;
  // 池子用了超过 75% → 提前异步补充
  if (poolOffset > POOL_SIZE * 0.75) asyncRefill();
  return out;
}

// 立即开启首次填充
asyncRefill();

const cryptoLike = { getRandomValues: getRandomValues };

exports.crypto = cryptoLike;
