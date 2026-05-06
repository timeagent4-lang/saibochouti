// crud: 通用增删改查 + 主密码设置 / 验证 + 到期提醒查询
// 全部按 cloud.getWXContext().OPENID 行级隔离；客户端传入的 openid 一律忽略
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const COLLECTIONS = ['credentials', 'accounts', 'items'];
const USERS = 'users';

// 客户端 Category（单数） ↔ 数据库集合名（复数）映射
const CATEGORY_TO_COLLECTION = {
  credential: 'credentials',
  account: 'accounts',
  item: 'items',
  // 容错：如果客户端传了复数，也接受
  credentials: 'credentials',
  accounts: 'accounts',
  items: 'items',
};

function err(code, message) { return { ok: false, code, message }; }
function ok(data) { return { ok: true, data }; }

function resolveCollection(category) {
  return CATEGORY_TO_COLLECTION[category] || null;
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return err('NO_OPENID', '无法获取用户');

  const action = event && event.action;
  try {
    switch (action) {
      case 'setMaster':       return await setMaster(OPENID, event);
      case 'verifyMaster':    return await verifyMaster(OPENID, event);
      case 'resetMaster':     return await resetMaster(OPENID, event);
      case 'list':            return await list(OPENID, event);
      case 'get':             return await get(OPENID, event);
      case 'create':          return await create(OPENID, event);
      case 'update':          return await update(OPENID, event);
      case 'remove':          return await remove(OPENID, event);
      case 'dueSoon':         return await dueSoon(OPENID, event);
      default:                return err('BAD_ACTION', '未知 action: ' + action);
    }
  } catch (e) {
    return err('DB_ERROR', e.message || String(e));
  }
};

/* ===== 主密码：设置 / 验证 ===== */

async function setMaster(openid, { salt, verifier }) {
  if (!salt || !verifier) return err('BAD_INPUT', '缺少 salt/verifier');
  const existing = await db.collection(USERS).where({ _openid: openid }).limit(1).get();
  if (existing.data.length > 0) {
    if (existing.data[0].verifier) return err('ALREADY_SET', '主密码已设置');
    await db.collection(USERS).doc(existing.data[0]._id).update({ data: { salt, verifier, updatedAt: db.serverDate() } });
  } else {
    await db.collection(USERS).add({ data: { _openid: openid, salt, verifier, createdAt: db.serverDate() } });
  }
  return ok({ ok: true });
}

async function verifyMaster(openid, { verifier }) {
  if (!verifier) return err('BAD_INPUT', '缺少 verifier');
  const r = await db.collection(USERS).where({ _openid: openid }).limit(1).get();
  if (r.data.length === 0 || !r.data[0].verifier) return err('NOT_SET', '尚未设置主密码');
  const ok2 = r.data[0].verifier === verifier;
  return ok({ valid: ok2 });
}

// resetMaster：删除该用户的主密码与所有加密档案（旧加密数据无法解密，只能清零重来）
// 必须客户端传入 confirm: 'RESET' 作为二次确认
async function resetMaster(openid, { confirm }) {
  if (confirm !== 'RESET') return err('BAD_INPUT', '需二次确认');
  let removed = { credentials: 0, accounts: 0, items: 0, users: 0 };
  for (const c of COLLECTIONS) {
    try {
      const r = await db.collection(c).where({ _openid: openid }).remove();
      removed[c] = (r.stats && r.stats.removed) || 0;
    } catch (e) { /* ignore */ }
  }
  try {
    const r = await db.collection(USERS).where({ _openid: openid }).remove();
    removed.users = (r.stats && r.stats.removed) || 0;
  } catch (e) { /* ignore */ }
  return ok({ removed });
}

/* ===== CRUD ===== */

async function list(openid, { category, limit = 50, skip = 0 }) {
  const col = resolveCollection(category);
  if (!col) return err('BAD_CATEGORY', '类目错误');
  // 限定范围，防止客户端传超大 limit
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
  const sk  = Math.min(Math.max(parseInt(skip,  10) || 0,  0), 1000);
  const r = await db.collection(col)
    .where({ _openid: openid })
    .orderBy('updatedAt', 'desc')
    .skip(sk).limit(lim)
    .get();
  return ok({ items: r.data });
}

async function get(openid, { category, id }) {
  const col = resolveCollection(category);
  if (!col || !id) return err('BAD_INPUT', '参数错误');
  const r = await db.collection(col).doc(id).get().catch(() => null);
  if (!r || !r.data || r.data._openid !== openid) return err('NOT_FOUND', '不存在或无权访问');
  return ok({ item: r.data });
}

async function create(openid, { category, doc }) {
  const col = resolveCollection(category);
  if (!col || !doc) return err('BAD_INPUT', '参数错误');
  const sanitized = sanitize(doc, openid);
  const r = await db.collection(col).add({ data: sanitized });
  return ok({ id: r._id });
}

async function update(openid, { category, id, doc }) {
  const col = resolveCollection(category);
  if (!col || !id || !doc) return err('BAD_INPUT', '参数错误');
  // 先确认归属
  const exist = await db.collection(col).doc(id).get().catch(() => null);
  if (!exist || !exist.data || exist.data._openid !== openid) return err('NOT_FOUND', '不存在或无权');
  const patch = sanitize(doc, openid, true);
  await db.collection(col).doc(id).update({ data: patch });
  return ok({ id });
}

async function remove(openid, { category, id }) {
  const col = resolveCollection(category);
  if (!col || !id) return err('BAD_INPUT', '参数错误');
  const exist = await db.collection(col).doc(id).get().catch(() => null);
  if (!exist || !exist.data || exist.data._openid !== openid) return err('NOT_FOUND', '不存在或无权');
  await db.collection(col).doc(id).remove();
  return ok({ id });
}

/* ===== 到期提醒 ===== */

async function dueSoon(openid, { withinDays = 14 }) {
  // 限制范围 1-365 天，防止客户端传超大范围
  const days = Math.min(Math.max(parseInt(withinDays, 10) || 14, 1), 365);
  const today = new Date();
  const future = new Date(today.getTime() + days * 86400000);
  const todayStr = today.toISOString().slice(0, 10);
  const futureStr = future.toISOString().slice(0, 10);
  // 集合名（复数） → 客户端 Category（单数）
  const COL_TO_CAT = { credentials: 'credential', accounts: 'account', items: 'item' };
  const tasks = COLLECTIONS.map(async (c) => {
    const r = await db.collection(c)
      .where({ _openid: openid, dueDate: _.gte(todayStr).and(_.lte(futureStr)) })
      .orderBy('dueDate', 'asc')
      .limit(20)
      .get();
    return r.data.map(d => ({ ...d, _category: COL_TO_CAT[c] }));
  });
  const results = await Promise.all(tasks);
  const merged = results.flat().sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  return ok({ items: merged });
}

/* ===== 工具 ===== */

function sanitize(doc, openid, isUpdate = false) {
  // 白名单字段；客户端传入的 _openid 等系统字段会被剔除
  const allowed = ['title', 'fields', 'plainHints', 'dueDate', 'remindBefore', 'repeat'];
  const out = {};
  for (const k of allowed) if (doc[k] !== undefined) out[k] = doc[k];
  out.updatedAt = db.serverDate();
  if (!isUpdate) {
    out.createdAt = db.serverDate();
    // 关键：云函数 add 不会自动注入 _openid，必须手动写
    // （客户端 SDK 才会自动注入；服务端必须显式声明归属）
    out._openid = openid;
  }
  return out;
}
