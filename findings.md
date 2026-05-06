# 发现与决策

## 需求
- 微信小程序"智能备忘录"，语音输入 + LLM 自动归类
- v1 模块：证件类、账号密码类、重要物品位置
- 多设备同步（多用户但用 openid 而非账号体系）
- 敏感数据云端零知识（端到端加密）

## 研究发现
- **微信小程序限制**：不支持本地 SQLite；`wx.storage` 仅 ~10MB 且非加密；必须配合云开发或自建后端
- **微信云开发 2024+ 计费**：免费体验 1 个月，之后基础版 ¥19.9/月
- **阿里云"录音文件识别极速版"**：单次音频 ≤60s，秒级返回，¥0.0008/秒
- **临时 AccessKey 限制**：通常 1-12 小时过期，不能放云函数环境变量；必须用 RAM 子用户长期 Key
- **DeepSeek API**：原生支持 JSON mode（`response_format: { type: "json_object" }`），非常适合结构化提取
- **小程序录音格式**：`wx.getRecorderManager` 默认 aac，可配置 mp3；阿里云 ASR 接受 mp3/wav/pcm

## 技术决策
| 决策 | 理由 |
|------|------|
| 微信小程序 + 云开发 | 用户指定平台 + 免运维 + openid 自动鉴权 |
| Vant Weapp UI | 微信生态最成熟的组件库 |
| 客户端 AES-GCM 加密 | 端到端零知识，云端泄露也无法解密 |
| PBKDF2 10 万轮 | NIST 推荐下限；权衡小程序性能 |
| 主密码内存 + 30min TTL | 平衡安全性与体验 |
| 云函数 Node.js 18 | 与本地开发环境一致；axios 等生态完整 |
| crypto-js 库 | 小程序环境兼容；TypeScript 类型完整 |
| **改用 @noble/ciphers + @noble/hashes** | crypto-js 不支持 AES-GCM；@noble 是现代纯 JS 实现，支持 GCM，体积小，TypeScript 原生 |
| 视觉方向 "Modern Vault" | 拒绝 AI 套皮（Inter / 紫渐变 / 通用蓝）；用米色稿纸 + 黄铜 + 中文衬线传递"私人保管"质感 |
| 字体策略 | 标题用 Songti SC（中式衬线 → 卷宗感）；正文苹方/雅黑（系统字 → 稳）；密码用 mono（视觉对齐）|

## 遇到的问题
| 问题 | 解决方案 |
|------|---------|
| 用户初始勾选"纯本地 SQLite + 多用户"自相矛盾 | 通过追问澄清，改为"云开发 + 端到端加密" |
| 临时 AccessKey 不能用于生产 | 标注 TODO，提示用户去 RAM 创建长期 Key |
| **@noble 包构建 npm 报模块未定义** | package.json 用 exports 字段做子路径导出，微信"构建 npm"只打入口 index.js（throw error 占位）。**vendor 化** 9 个 CJS 到 `miniprogram/utils/_noble/` |
| **pop-core 错误信息泄露完整请求 URL（含 AccessKey/Signature）** | 云函数返回前过 `scrubSecrets()` |
| 找不到 find-skills 工具 | 通过 `npx skills add` CLI 手动安装到 `.agents/skills/` |
| crypto-js 不支持 AES-GCM | 改用 `@noble/ciphers` + `@noble/hashes` |
| `interface Data` 在多页冲突 | TS 文件无 import 时是 script，加 `export {}` 变 module |
| Modern Vault 与用户期望（暖手账风）有偏差 | Warm Journal；保留宋体+mono |
| v1 范围在 UI 参考中被默默扩大 | 与用户对齐方案 B：仅吸收"到期提醒" |
| 阿里云 NLS `40020503 No permission!` | RAM 子用户加 `AliyunNLSFullAccess` |
| 阿里云 NLS `Gateway:FREE_TRIAL_EXPIRED` | 控制台开通商用版 + 充值 |
| crud `BAD_INPUT` 参数错误 | 客户端 Category 是单数（`item`），云函数集合名是复数（`items`），用 `CATEGORY_TO_COLLECTION` 映射兼容 |
| edit 保存后无跳转 | list 是 tabBar 页面，禁止 `redirectTo`，改 `switchTab` + storage 传目标 tab |
| **云函数写库后查不到 / 主密码设了下次还要重设** | **云开发云函数侧 `db.add` 不会自动注入 `_openid`**（只有客户端 SDK 才会）。所有 add 都必须显式 `_openid: cloud.getWXContext().OPENID` |
| 「我的身份证在哪」搜不到但「身份证」可以 | 纯 substring 匹配遇到口语句子失效。`utils/search.ts` 用「中文停用词剥离 + 2-gram 切片 + token OR 匹配」轻量替代分词，零依赖、覆盖口语 |

## 资源
- 微信云开发文档：https://developers.weixin.qq.com/miniprogram/dev/wxcloud/basis/getting-started.html
- 阿里云智能语音交互：https://help.aliyun.com/document_detail/90727.html
- DeepSeek API：https://api-docs.deepseek.com/
- Vant Weapp：https://vant-ui.github.io/vant-weapp/
- skills.sh 排行榜：https://skills.sh/

## 视觉/浏览器发现
- 已抓取 vercel-labs/skills README → 学到 `npx skills` CLI 用法
- 已抓取 skills.sh leaderboard → 确认 `find-skills` 是排行榜第 1
- 已抓取 `othmanadi/planning-with-files` SKILL.md → 学到三文件方法论

---
*每执行 2 次查看/浏览器/搜索操作后更新此文件*
*防止视觉信息丢失*
