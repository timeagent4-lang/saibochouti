// extract: 调 DeepSeek JSON mode 把自然语言抽取成 {category, fields, confidence}
// 三类 schema 与客户端 schema 必须保持一致
const cloud = require('wx-server-sdk');
const https = require('https');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const SCHEMAS = {
  credential: {
    label: '证件',
    intent: '身份证、驾驶证、护照、社保卡、银行卡等带号码的官方证件',
    fields: [
      { key: 'name',     desc: '证件名称，如 身份证 / 驾驶证' },
      { key: 'holder',   desc: '持有人姓名' },
      { key: 'number',   desc: '证件号码（敏感）' },
      { key: 'expireAt', desc: '有效期 YYYY-MM-DD' },
      { key: 'note',     desc: '备注' },
    ],
  },
  account: {
    label: '账号密码',
    intent: '网站、App、邮箱、银行 等需要登录的账户',
    fields: [
      { key: 'service',  desc: '服务名，如 网易邮箱 / 微博' },
      { key: 'username', desc: '用户名/账号/手机号/邮箱' },
      { key: 'password', desc: '密码（敏感）' },
      { key: 'url',      desc: '登录入口 URL' },
      { key: 'note',     desc: '备注' },
    ],
  },
  item: {
    label: '物品位置',
    intent: '钥匙、首饰、合同、存折、护照实物 等需要记住"放在哪里"的东西',
    fields: [
      { key: 'name',     desc: '物品名称，如 钱包 / 户口本 / 备用钥匙' },
      { key: 'location', desc: '存放位置，如 书房抽屉第二层 / 床头柜里' },
      { key: 'note',     desc: '备注' },
    ],
  },
};

function buildSystemPrompt() {
  const lines = [];
  lines.push('你是一个把中文口语整理成结构化档案的助手。');
  lines.push('请把用户的一句话归到下列三类之一，并抽取字段。必须输出严格 JSON。');
  lines.push('');
  for (const [cat, s] of Object.entries(SCHEMAS)) {
    lines.push(`【${cat}】${s.label}：${s.intent}`);
    for (const f of s.fields) {
      lines.push(`  - ${f.key}: ${f.desc}`);
    }
  }
  lines.push('');
  lines.push('输出格式（不要任何多余文字）：');
  lines.push('{');
  lines.push('  "category": "credential" | "account" | "item",');
  lines.push('  "fields": { "字段key": "字段值", ... 仅包含确定能提取出的字段 },');
  lines.push('  "confidence": 0~1 的浮点数，表示分类与抽取的把握');
  lines.push('}');
  lines.push('如果信息严重不足，confidence 给低分（<0.5）。不要编造不存在的字段值。');
  return lines.join('\n');
}

function callDeepSeek(text, apiKey, model) {
  const body = JSON.stringify({
    model: model || 'deepseek-chat',
    messages: [
      { role: 'system', content: buildSystemPrompt() },
      { role: 'user', content: text },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.2,
    max_tokens: 400,
  });
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.deepseek.com',
      port: 443,
      path: '/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(body),
      },
      timeout: 30_000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        try { resolve({ status: res.statusCode, json: JSON.parse(raw), raw }); }
        catch (e) { reject(new Error('DeepSeek 响应解析失败 status=' + res.statusCode + ' body=' + raw.slice(0, 300))); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('DeepSeek 请求超时')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function scrubSecrets(msg) {
  if (!msg) return msg;
  let s = String(msg);
  s = s.replace(/sk-[A-Za-z0-9]{16,}/g, 'sk-***');
  s = s.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***');
  if (s.length > 400) s = s.slice(0, 400) + '…';
  return s;
}

function sanitizeExtraction(parsed) {
  const out = { category: null, title: '', fields: {}, confidence: 0 };
  if (!parsed || typeof parsed !== 'object') return out;
  if (SCHEMAS[parsed.category]) out.category = parsed.category;
  if (typeof parsed.title === 'string') out.title = parsed.title.slice(0, 40).trim();
  if (parsed.fields && typeof parsed.fields === 'object' && out.category) {
    const allowed = new Set(SCHEMAS[out.category].fields.map(f => f.key));
    for (const [k, v] of Object.entries(parsed.fields)) {
      if (allowed.has(k) && (typeof v === 'string' || typeof v === 'number')) {
        out.fields[k] = String(v).slice(0, 200);
      }
    }
  }
  if (typeof parsed.confidence === 'number') {
    out.confidence = Math.max(0, Math.min(1, parsed.confidence));
  }
  return out;
}

exports.main = async (event) => {
  const text = (event && event.text || '').trim();
  if (!text) return { ok: false, code: 'BAD_INPUT', message: '缺少 text' };
  if (text.length > 500) return { ok: false, code: 'TOO_LONG', message: '文本过长（>500字）' };

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return { ok: false, code: 'CONFIG', message: 'DEEPSEEK_API_KEY 未配置' };
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

  let resp;
  try {
    resp = await callDeepSeek(text, apiKey, model);
  } catch (e) {
    return { ok: false, code: 'LLM_REQUEST_FAIL', message: scrubSecrets(e.message || String(e)) };
  }
  if (resp.status !== 200) {
    const m = resp.json && resp.json.error && resp.json.error.message;
    return { ok: false, code: 'LLM_HTTP_' + resp.status, message: scrubSecrets(m || resp.raw.slice(0, 300)) };
  }

  const content = resp.json
    && resp.json.choices
    && resp.json.choices[0]
    && resp.json.choices[0].message
    && resp.json.choices[0].message.content;
  if (!content) return { ok: false, code: 'LLM_EMPTY', message: '模型返回为空' };

  let parsed;
  try { parsed = JSON.parse(content); }
  catch (e) { return { ok: false, code: 'LLM_BAD_JSON', message: '模型未返回有效 JSON: ' + content.slice(0, 200) }; }

  const result = sanitizeExtraction(parsed);
  if (!result.category) {
    // 低置信度 / 未识别：不透传原始模型输出，避免绕过字段白名单
    return { ok: true, data: { category: null, title: '', fields: {}, confidence: 0 } };
  }
  return { ok: true, data: result };
};
