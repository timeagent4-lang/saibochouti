const cloud = require('wx-server-sdk');
const https = require('https');
const RPCClient = require('@alicloud/pop-core').RPCClient;

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

// ---- Token 缓存（云函数实例级，重启失效，符合 24h 过期机制）----
let cachedToken = null; // { token, expireAt }

async function fetchNlsToken() {
  if (cachedToken && cachedToken.expireAt > Date.now() + 60_000) {
    return cachedToken.token;
  }
  const ak = process.env.ALI_AK_ID;
  const sk = process.env.ALI_AK_SECRET;
  if (!ak || !sk) throw new Error('TOKEN_CONFIG: ALI_AK_ID/SECRET 未配置');
  // 形态校验：阿里云 RAM AccessKey 一般以 LTAI 开头，长度 24+；常见误填 sk-(DeepSeek)
  if (/^sk-/i.test(ak)) throw new Error('TOKEN_CONFIG: ALI_AK_ID 似为 DeepSeek key（sk- 开头），应填阿里云 LTAI 开头的 RAM AccessKey ID');
  if (!/^LTAI/i.test(ak)) throw new Error('TOKEN_CONFIG: ALI_AK_ID 格式异常（阿里云 RAM key 通常 LTAI 开头）');

  const client = new RPCClient({
    accessKeyId: ak,
    accessKeySecret: sk,
    endpoint: 'https://nls-meta.cn-shanghai.aliyuncs.com',
    apiVersion: '2019-02-28',
  });
  let res;
  try {
    res = await client.request('CreateToken', {}, { method: 'POST' });
  } catch (e) {
    // pop-core 错误：常见 InvalidAccessKeyId.NotFound / SignatureDoesNotMatch / Forbidden.RAM
    const code = (e && (e.code || e.name)) || 'UNKNOWN';
    throw new Error('TOKEN_REQUEST_FAIL[' + code + ']: ' + scrubSecrets(e && e.message));
  }
  const tok = res && res.Token;
  if (!tok || !tok.Id) {
    // 把响应体（脱敏）一起带回，方便定位字段错位
    throw new Error('TOKEN_RESPONSE_BAD: ' + scrubSecrets(JSON.stringify(res || {})));
  }
  cachedToken = { token: tok.Id, expireAt: tok.ExpireTime * 1000 };
  return tok.Id;
}

// ---- 调用 FlashRecognizer ----
function flashRecognize(audioBuffer, token, appkey, format) {
  return new Promise((resolve, reject) => {
    const query = `appkey=${encodeURIComponent(appkey)}&token=${encodeURIComponent(token)}&format=${format}&sample_rate=16000`;
    const opts = {
      hostname: 'nls-gateway-cn-shanghai.aliyuncs.com',
      port: 443,
      path: `/stream/v1/FlashRecognizer?${query}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': audioBuffer.length,
      },
      timeout: 30_000,
    };
    const req = https.request(opts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        try { resolve(JSON.parse(body)); }
        catch (e) { reject(new Error('ASR 响应解析失败: ' + body.slice(0, 200))); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('ASR 请求超时')); });
    req.on('error', reject);
    req.write(audioBuffer);
    req.end();
  });
}

// ---- 从识别结果中抽取纯文本 ----
function extractText(result) {
  if (!result || result.status !== 20000000) return '';
  const sentences = (result.flash_result && result.flash_result.sentences) || [];
  return sentences.map((s) => s.text || '').join('').trim();
}

// ---- 脱敏：去掉错误信息中可能含有的密钥/签名/token ----
function scrubSecrets(msg) {
  if (!msg) return msg;
  let s = String(msg);
  // 把整段 query string 都砍掉（pop-core 错误里常带完整 URL）
  s = s.replace(/\?[^\s'"]*/g, '?[query-redacted]');
  // 单独参数兜底
  s = s.replace(/(AccessKeyId|Signature|SignatureNonce|token)=[^&\s'"]+/gi, '$1=***');
  // sk- / LTAI 开头的 key 兜底
  s = s.replace(/sk-[A-Za-z0-9]{16,}/g, 'sk-***');
  s = s.replace(/LTAI[A-Za-z0-9]{12,}/g, 'LTAI***');
  // 截断
  if (s.length > 400) s = s.slice(0, 400) + '…';
  return s;
}

exports.main = async (event) => {
  const fileID = event && event.fileID;
  if (!fileID) return { ok: false, code: 'BAD_INPUT', message: '缺少 fileID' };

  const { OPENID } = cloud.getWXContext();
  // 安全：只允许处理 OPENID 自己路径下的录音
  if (!fileID.includes(`/asr/${OPENID}/`)) {
    return { ok: false, code: 'FORBIDDEN', message: '路径不合法' };
  }

  const appkey = process.env.ALI_ASR_APPKEY;
  if (!appkey) return { ok: false, code: 'CONFIG', message: 'ALI_ASR_APPKEY 未配置' };

  let buffer;
  try {
    const dl = await cloud.downloadFile({ fileID });
    buffer = dl.fileContent;
  } catch (e) {
    return { ok: false, code: 'DOWNLOAD_FAIL', message: '录音下载失败: ' + e.message };
  }

  // 推断 format（默认 mp3，文件名含 .pcm 则按 pcm）
  let format = 'mp3';
  if (/\.wav$/i.test(fileID)) format = 'wav';
  else if (/\.pcm$/i.test(fileID)) format = 'pcm';
  else if (/\.aac$/i.test(fileID)) format = 'aac';

  let text = '';
  let asrErr = null;
  try {
    const token = await fetchNlsToken();
    const result = await flashRecognize(buffer, token, appkey, format);
    text = extractText(result);
    if (!text && result && result.message) {
      asrErr = scrubSecrets(result.message);
    }
  } catch (e) {
    asrErr = scrubSecrets(e.message || String(e));
  }

  // 用完即删（无论成功失败）
  cloud.deleteFile({ fileList: [fileID] }).catch(() => {});

  if (asrErr && !text) {
    return { ok: false, code: 'ASR_FAIL', message: asrErr };
  }
  return { ok: true, data: { text } };
};
