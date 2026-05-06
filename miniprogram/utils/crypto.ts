/**
 * 端到端加密工具
 * - PBKDF2-SHA256，10 万轮，派生 64 字节：前 32 字节作 AES-GCM key，后 32 字节作 verifier
 * - AES-GCM-256 加密敏感字段；iv 随机 12 字节
 *
 * 依赖：vendored @noble/ciphers + @noble/hashes（在 utils/_noble/ 下，
 * 绕开微信"构建 npm"对 package.json exports 字段的兼容性问题）
 */

// @ts-ignore - vendored CJS modules without .d.ts
import { gcm } from './_noble/ciphers/aes.js';
// @ts-ignore
import { pbkdf2 } from './_noble/hashes/pbkdf2.js';
// @ts-ignore
import { sha256 } from './_noble/hashes/sha2.js';
// @ts-ignore - 取 polyfill 的 crypto.getRandomValues
import { crypto as _wxCrypto } from './_noble/ciphers/crypto.js';

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  _wxCrypto.getRandomValues(out);
  return out;
}

const PBKDF2_ITER = 100_000;
const KEY_LEN_BYTES = 64; // 32 (kek) + 32 (verifier)
const IV_LEN_BYTES = 12;
const SALT_LEN_BYTES = 16;

export interface EncryptedField {
  v: 1;
  iv: string;   // base64
  ct: string;   // base64 (含 GCM tag)
}

export interface DerivedKey {
  /** 加密密钥（32 字节，仅内存） */
  kek: Uint8Array;
  /** 验证哈希（32 字节，可上传到云端） */
  verifier: Uint8Array;
}

/* === 编码工具：小程序 wx.base64* 在数据线程不一定可用，自实现 === */
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 3 <= bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64_CHARS[(n >> 18) & 63] + B64_CHARS[(n >> 12) & 63]
         + B64_CHARS[(n >> 6) & 63]  + B64_CHARS[n & 63];
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out += B64_CHARS[(n >> 18) & 63] + B64_CHARS[(n >> 12) & 63] + '==';
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64_CHARS[(n >> 18) & 63] + B64_CHARS[(n >> 12) & 63] + B64_CHARS[(n >> 6) & 63] + '=';
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const padding = (clean.match(/=+$/) ?? [''])[0].length;
  const len = (clean.length / 4) * 3 - padding;
  const out = new Uint8Array(len);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64_CHARS.indexOf(clean[i]) << 18)
            | (B64_CHARS.indexOf(clean[i + 1]) << 12)
            | ((clean[i + 2] === '=' ? 0 : B64_CHARS.indexOf(clean[i + 2])) << 6)
            | (clean[i + 3] === '=' ? 0 : B64_CHARS.indexOf(clean[i + 3]));
    if (p < len) out[p++] = (n >> 16) & 0xff;
    if (p < len) out[p++] = (n >> 8) & 0xff;
    if (p < len) out[p++] = n & 0xff;
  }
  return out;
}

const TEXT_ENCODER = (() => {
  // 小程序部分基础库 TextEncoder 不存在；回退到自实现 UTF-8
  return {
    encode(str: string): Uint8Array {
      const out: number[] = [];
      for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i);
        if (c < 0x80) {
          out.push(c);
        } else if (c < 0x800) {
          out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
        } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          const c2 = str.charCodeAt(++i);
          c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
          out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f),
                   0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
        } else {
          out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
        }
      }
      return Uint8Array.from(out);
    },
    decode(bytes: Uint8Array): string {
      let out = '';
      let i = 0;
      while (i < bytes.length) {
        const b = bytes[i++];
        if (b < 0x80) {
          out += String.fromCharCode(b);
        } else if (b < 0xe0) {
          out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
        } else if (b < 0xf0) {
          out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
        } else {
          const cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12)
                   | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
          const off = cp - 0x10000;
          out += String.fromCharCode(0xd800 + (off >> 10), 0xdc00 + (off & 0x3ff));
        }
      }
      return out;
    },
  };
})();

/* === 核心 API === */

export function newSalt(): Uint8Array {
  return randomBytes(SALT_LEN_BYTES);
}

/**
 * PBKDF2 派生：返回 kek（32B） + verifier（32B）
 */
export function deriveKey(masterPassword: string, salt: Uint8Array): DerivedKey {
  const out = pbkdf2(sha256, TEXT_ENCODER.encode(masterPassword), salt, {
    c: PBKDF2_ITER,
    dkLen: KEY_LEN_BYTES,
  });
  return {
    kek: out.slice(0, 32),
    verifier: out.slice(32, 64),
  };
}

/** 比较两段字节是否相等（常量时间） */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function encryptField(plaintext: string, kek: Uint8Array): EncryptedField {
  const iv = randomBytes(IV_LEN_BYTES);
  const ct = gcm(kek, iv).encrypt(TEXT_ENCODER.encode(plaintext));
  return { v: 1, iv: bytesToBase64(iv), ct: bytesToBase64(ct) };
}

export function decryptField(field: EncryptedField, kek: Uint8Array): string {
  const iv = base64ToBytes(field.iv);
  const ct = base64ToBytes(field.ct);
  const pt = gcm(kek, iv).decrypt(ct);
  return TEXT_ENCODER.decode(pt);
}
