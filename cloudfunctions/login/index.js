// login: 返回当前用户的 openid，以及该用户是否已设过主密码
// 不接受任何客户端传入的 openid，全部由 cloud.getWXContext() 注入
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const USERS = 'users';

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) {
    return { ok: false, code: 'NO_OPENID', message: '无法获取用户 openid' };
  }
  try {
    const r = await db.collection(USERS).where({ _openid: OPENID }).limit(1).get();
    const user = r.data && r.data[0];
    return {
      ok: true,
      data: {
        openid: OPENID,
        hasMaster: Boolean(user && user.verifier && user.salt),
        salt: user ? user.salt || null : null,
      },
    };
  } catch (e) {
    return { ok: false, code: 'DB_ERROR', message: e.message || String(e) };
  }
};
