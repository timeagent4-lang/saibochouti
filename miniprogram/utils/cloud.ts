/**
 * 云函数调用统一封装
 * 约定：所有云函数返回 { ok: true, data } 或 { ok: false, code, message }
 */

export interface CloudOk<T> { ok: true; data: T }
export interface CloudErr { ok: false; code: string; message: string }
export type CloudResult<T> = CloudOk<T> | CloudErr;

export async function callFn<T = unknown>(
  name: string,
  data: Record<string, unknown> = {},
): Promise<CloudResult<T>> {
  const t0 = Date.now();
  try {
    const res = await wx.cloud.callFunction({ name, data });
    const result = res.result as CloudResult<T>;
    if (!result || typeof result !== 'object') {
      console.warn('[callFn]', name, 'invalid response');
      return { ok: false, code: 'INVALID_RESPONSE', message: `[${name}] 云函数返回格式异常` };
    }
    // 只记 ok/code，不记返回体（避免明文提示/密文进 console）
    const tag = result.ok ? 'ok' : 'err:' + (result as CloudErr).code;
    console.log('[callFn]', name, `${Date.now() - t0}ms`, tag);
    return result;
  } catch (e) {
    const err = e as { errMsg?: string };
    const msg = err.errMsg ?? String(e);
    console.error('[callFn]', name, `${Date.now() - t0}ms FAILED`, msg);
    return {
      ok: false,
      code: 'CLOUD_CALL_FAILED',
      message: `[${name}] ${msg}`,
    };
  }
}

/** 统一 toast，错误用红字 */
export function toast(message: string, isError = false): void {
  wx.showToast({
    title: message.length > 14 ? message.slice(0, 13) + '…' : message,
    icon: isError ? 'error' : 'none',
    duration: 1800,
  });
}
