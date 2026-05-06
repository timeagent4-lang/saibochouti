/**
 * 轻量中文/英文搜索工具：把口语查询拆成有意义的关键词再做匹配
 *
 * 设计：
 * - 不做真正的中文分词（要词典/模型，对小程序太重）；改用「停用词剥离 + 字面切片」
 * - 剥离常见疑问/语气/方位词后，剩余字符全部作为候选 token
 * - 同时按 2-gram 切片增加覆盖（"身份证" → "身份"+"份证"）
 * - 命中策略：所有 token 中至少一个能在 haystack 里 substring 匹配（OR）即认为命中
 */

// 中文常见停用词：人称、助词、疑问词、方位词、动词等
const STOPWORDS_ZH = new Set([
  '我', '你', '他', '她', '它', '我们', '你们', '他们',
  '的', '了', '吗', '呢', '吧', '啊', '呀', '哦', '嘛',
  '是', '在', '有', '没', '没有', '不', '也', '都', '还', '就',
  '把', '将', '被', '让', '给', '从', '对', '为', '和', '与', '及', '跟', '或',
  '哪', '哪里', '哪儿', '什么', '怎么', '怎么样', '为什么', '谁', '多少', '几',
  '上', '下', '里', '外', '中', '前', '后', '左', '右', '边', '面',
  '能', '会', '可以', '想', '要', '请', '帮', '帮我', '查', '查一下', '找', '找一下', '搜', '搜索',
  '一下', '看看', '一个', '个',
]);

const STOPWORDS_EN = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been',
  'i', 'me', 'my', 'mine', 'we', 'our', 'you', 'your', 'he', 'she', 'it', 'they',
  'where', 'what', 'which', 'who', 'how', 'why', 'when',
  'find', 'search', 'show', 'me', 'please', 'have', 'has', 'had',
  'in', 'on', 'at', 'to', 'of', 'for', 'with', 'by',
]);

/**
 * 把查询字符串拆成关键词。
 * 处理流程：
 *  1) 全部转小写 + trim
 *  2) 把非中英文字母数字的字符当分隔符（标点、空格、emoji 等）
 *  3) 对每个分段：
 *     - 英文/数字：整段当 token
 *     - 中文：剥离停用词字符后剩余拼回；如长度 ≥2 取整段 + 全部 2-gram
 *  4) 去重 + 过滤掉单字停用词
 */
export function tokenize(query: string): string[] {
  const q = (query || '').toLowerCase().trim();
  if (!q) return [];

  const tokens = new Set<string>();
  // 用「非字母数字非中文」切段
  const segments = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  for (const seg of segments) {
    if (!seg) continue;

    // 全英文/数字段：直接当一个 token（停用词整段过滤）
    if (/^[a-z0-9]+$/.test(seg)) {
      if (!STOPWORDS_EN.has(seg) && seg.length >= 1) tokens.add(seg);
      continue;
    }

    // 含中文：先剥离单字停用词，再生成 1-gram + 2-gram
    const chars = Array.from(seg);
    const kept: string[] = [];
    for (const ch of chars) {
      // 单字停用词整体跳过
      if (STOPWORDS_ZH.has(ch)) continue;
      kept.push(ch);
    }
    if (kept.length === 0) continue;

    const cleaned = kept.join('');
    // 整段（剥离后）也加入：覆盖完整词条匹配
    if (cleaned.length >= 2) tokens.add(cleaned);

    // 同时把原段（未剥离）加入，应对停用词其实是词内字符的情况（如「下班」的「下」）
    if (seg.length >= 2) tokens.add(seg);

    // 2-gram 切片：让"身份证在哪" → 剥离后是"身份证"，再切"身份"+"份证"
    if (cleaned.length >= 2) {
      for (let i = 0; i + 2 <= cleaned.length; i++) {
        tokens.add(cleaned.slice(i, i + 2));
      }
    }
    // 单字（仅当不是停用词且原段较短时）
    if (cleaned.length === 1) tokens.add(cleaned);
  }

  // 过滤掉再次落入停用词的整段
  return [...tokens].filter(t => !STOPWORDS_ZH.has(t) && !STOPWORDS_EN.has(t));
}

/**
 * 在 haystack 里搜匹配。
 * - 没有 token：返回 true（空查询不过滤）
 * - 任一 token 是 haystack 子串就命中
 */
export function matchesQuery(haystack: string, tokens: string[]): boolean {
  if (!tokens || tokens.length === 0) return true;
  const h = (haystack || '').toLowerCase();
  if (!h) return false;
  for (const t of tokens) {
    if (t && h.indexOf(t) >= 0) return true;
  }
  return false;
}
