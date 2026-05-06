# 任务计划：LifeManager 智能生活助手小程序

## 目标
做一个微信小程序：用户语音说一句话 → 阿里云 ASR 转文字 → DeepSeek 结构化为键值对 → 用户确认后入库；敏感字段端到端加密、云端零知识。

**v1 范围（2026-05-03 修订，方案 B）：**
- 三类档案：证件 / 账号密码 / 物品位置
- **到期提醒**（证件换证、信用卡还款、会员续费等带 dueDate 的条目）
- 暂不做：账本（记账）、找东西（搜索）、吉祥物 / 农历问候 → v2

## 当前阶段
**阶段 1—4 均已联调走通 ✅**：语音 → ASR → LLM 结构化 → 加密入库 → 档案列表读取全链路验证通过。
**阶段 5 实装完成**（1 项待用户线下操作：换正式 RAM Key）。

## 全局约束（任何阶段都要遵守）
1. **安全红线**
   - 主密码绝不上传；仅本地 PBKDF2 派生（10 万轮迭代）
   - 敏感字段（password / 证件号 / 银行卡号）必须 AES-GCM 加密后再写库
   - 所有云函数 DB 操作必须用 `cloud.getWXContext().OPENID` 行级隔离，禁止信任客户端传入的 openid
   - DeepSeek、阿里云密钥**只放云函数环境变量**，绝不进客户端
   - ASR 完成后立即删除录音文件
   - 启用云数据库安全规则：`auth.openid == doc._openid`
2. **凭据管理**
   - 所有密钥仅存于 `credentials.local.json`（已 gitignore）
   - 提交前自检不得包含任何 `accessKey` / `apiKey` / `wx[a-z0-9]{16}` 形式的字符串
3. **代码规范**
   - 优先 TypeScript；禁用 `any`
   - 云函数统一错误返回 `{ ok:false, code, message }`
   - 不写无意义注释和 docstring
   - 函数行数不超过 80 行（除非有显式理由）
4. **流程纪律**
   - 任何复杂任务先更新本文件
   - 每次工具/搜索操作 ≤2 次后须把发现写入 `findings.md`
   - 每个阶段完成立即更新状态、记录改动文件
   - 同一错误连续 3 次失败必须升级给用户

## 凭据现状（仅说明，值在 credentials.local.json）
| 项 | 状态 |
|---|---|
| 微信 AppID | ✅ 已有 |
| 云开发 envId | ✅ 已有 |
| 阿里云 ASR AppKey | ✅ 已有 |
| 阿里云 AccessKey ID/Secret | ⚠️ 仅有临时 Key，正式部署前需换长期 RAM Key |
| DeepSeek API Key | ❌ 待用户提供 |

## 各阶段

### 阶段 0：脚手架与基础工具
- [x] 初始化项目结构（`miniprogram/` + `cloudfunctions/`）
- [x] `project.config.json` 填入 AppID 和 envId
- [x] `app.json` / `app.ts` / 全局样式
- [x] design tokens（`styles/tokens.wxss`）— Modern Vault 美学
- [x] 三个核心页面静态稿（index/list/detail）+ 假数据
- [ ] 安装 Vant Weapp（推迟到阶段 2 表单页时再装，避免无谓的 npm 构建步骤）
- [x] `utils/crypto.ts` stub（实装在阶段 1）
- [x] `utils/cloud.ts`：云函数调用封装、统一错误处理
- [x] `utils/schema.ts`：三类数据 schema 与字段加密标记
- **状态：** complete

### 阶段 0.5：视觉重塑 + 提醒模块加入 v1（2026-05-03 新增）
触发：用户提供参考 UI（暖橙朱砂 + 插画 + 圆角手账风），并希望 v1 加入「到期提醒」。
- [x] 改写 `styles/tokens.wxss`：调色板从 Modern Vault → **Warm Journal**（米奶 #fdf6ec / 朱砂 #d94f3a / 暖橙 #f5a623 / 翡绿保留作 secured 标签）
- [x] 字体策略：标题保留宋体（识别符），正文换更柔和的系统字（PingFang SC），密码/证件号继续 mono
- [x] 重画 index 首页：问候 + **今日提醒朱砂卡片** + 录音区
- [x] 重画 list / detail：圆角增大、暖色卡片、保留 secured 标签、list 项可显示 dueLabel
- [x] schema 加 `ReminderInfo` 类型与 `daysUntil()` 工具（`dueDate`、`remindBefore`、`repeat`）
- [x] 首页"今日提醒"按紧急程度排序（3 天内高亮）
- **状态：** complete

### 阶段 1：登录与主密码
- [x] 云函数 `login`：返回 openid + hasMaster + salt（从 users 集合查询）
- [x] 主密码设置页（`pages/master`，mode=set）：PBKDF2-SHA256 100k 次 → 本地拆分 64B 为 kek + verifier，仅上传 verifier
- [x] 主密码解锁页（`pages/master`，mode=unlock）：本地校验 → 内存保留 kek + 30 分钟 TTL滑动
- [x] 冷启动检测（`app.ts.bootstrap`）：未解锁 `wx.reLaunch` 主密码页
- **状态：** complete

### 阶段 2：数据模型 + 手动录入（与阶段 3 并行）
- [x] 云数据库三集合设计：`credentials` / `accounts` / `items`（另 `users` 存 verifier+salt）
- [x] 公共字段：`_openid`、`title`、`fields`(含 enc/value)、`plainHints`(明文切片)、`createdAt`、`updatedAt`、`dueDate?`、`remindBefore?`、`repeat?`
- [x] 安全规则：4 个集合均设为「仅创建者可读写」（2026-05-04 用户在控制台设置；DB 读写全走云函数 crud）
- [x] 云函数 `crud`：8 个 action（setMaster/verifyMaster/list/get/create/update/remove/dueSoon），全部以 OPENID 隔离、字段白名单
- [x] 云函数 `dueSoon`（合并到 crud action）：查询未来 N 天内到期的条目
- [x] 列表页：分 tab 三类 + 右下角 + FAB 新增
- [x] 详情页：默认遮罩、点击揭示时 `decryptField`、复制、跳编辑、删除
- [x] 手动新增/编辑表单（`pages/edit`）：动态 schema 渲染 + 客户端加密 + plainHints 抽取
- **状态：** complete

### 阶段 3：语音输入链路
- [x] 录音组件：`wx.getRecorderManager`，最长 60s mp3，首页 FAB 按住开始 / 松开结束（[utils/recorder.ts](miniprogram/utils/recorder.ts)）
- [x] 上传到云存储 `asr/{openid}/{ts}.mp3`（上传后拿到 fileID）
- [x] 云函数 `transcribe`：调阿里云录音文件识别极速版（[cloudfunctions/transcribe/index.js](cloudfunctions/transcribe/index.js)）
- [x] 完成后调 `cloud.deleteFile` 立即删除录音文件
- [ ] 云函数环境变量配置：`ALI_AK_ID` / `ALI_AK_SECRET` / `ALI_ASR_APPKEY`（用户在控制台填）
- [x] 客户端录音中动效：吊销动画 + 计时（沿用既有 fab--on 样式）
- [x] 转文后弹窗展示文本，可手工编辑 → 点击「记下来」预留到阶段 4 接 LLM
- **状态：** code complete，等用户部署 + 配环境变量后联调

### 阶段 4：LLM 结构化与确认
- [x] 云函数 `extract`：DeepSeek JSON mode
- [x] Prompt：传入文本 + 三类 schema 描述，要求输出 `{category, title, fields, confidence}`
- [x] edit 页接收 voice 时调 extract，自动切类目 + 回填字段
- [x] 低置信度（<0.4）提示手动选类目；<0.7 提示核对
- [ ] 用户部署云函数 `extract` + 配环境变量 `DEEPSEEK_API_KEY`
- [ ] 联调验证
- **状态：** code complete，等部署联调

### 阶段 5：搜索与体验打磨
- [x] **智能分词搜索**：[utils/search.ts](miniprogram/utils/search.ts) 提供 `tokenize()`（剩余中文停用词 + 2-gram） + `matchesQuery()`，应对口语查询「我的身份证在哪」 → token 含「身份证」、「身份」、「份证」
- [x] 首页搜索栏改为内联 input：输入即实时过滤三类全量（`__searchIndex`，refresh 时合并），结果插入在顶部；query 为空时恢复首页原貌
- [x] 列表页内联过滤同步接入 tokenize
- [x] 隐私政策页 [pages/privacy](miniprogram/pages/privacy/index.wxml)（6 条款）
- [x] 设置页 [pages/settings](miniprogram/pages/settings/index.wxml)：统计 / 主密码管理 / 隐私 / 版本
- [x] **移除「加密备份导出」**（2026-05-04 用户反馈：这个功能不实用 + 只能转发到聊天，选项贫乏）
- [x] **删除独立 pages/search**（首页已可内联搜索，独立页多余）
- [x] UI 走查：空态已区分「无记录」/「未命中」；各页 design tokens 一致
- [x] 快捷「提醒」不再弹 toast，改为跳转档案列表
- [ ] AccessKey 从临时换为正式 RAM 子用户长期 Key（用户线下操作）
- **状态：** code complete

## 关键问题
1. DeepSeek API Key 何时提供？
2. 云开发付费版是否已开通（基础版 ¥19.9/月）？
3. 是否要 v1 就支持 OCR 拍证件照（推荐 v2 再做）？

## 已做决策
| 决策 | 理由 |
|------|------|
| 平台选微信小程序 | 用户指定 |
| 后端用云开发 | 自动 openid 鉴权、免运维 |
| LLM 选 DeepSeek | 国内可直连、JSON mode、价格便宜 |
| ASR 选阿里云录音文件识别极速版 | 中文准确率高、有免费额度、≤60s 秒级返回 |
| 端到端加密用 AES-GCM + PBKDF2 | 标准方案、抗暴力破解、有完整性校验 |
| 不做账号体系 | openid 天然多用户隔离 |
| v1 不做自定义模板 | 收敛范围、避免 LLM 提示词复杂度爆炸 |
| **2026-05-03 视觉转向 Warm Journal** | 用户提供参考图；暖色插画风亲和力更高；保留宋体 + mono 作为"严肃内核" |
| **2026-05-03 提醒模块进 v1** | 与主诉求（"记不住"）强相关；只需 1 字段 + 1 云函数，成本可控 |
| **账本 / 找东西 / 吉祥物推到 v2** | 范围控制，避免 v1 满溢 |

## 遇到的错误
| 错误 | 尝试次数 | 解决方案 |
|------|---------|---------|
| 阿里云 token 获取失败（信息模糊） | 1 | 改写 `fetchNlsToken`：分 TOKEN_CONFIG / TOKEN_REQUEST_FAIL[code] / TOKEN_RESPONSE_BAD 三类错误码；前置校验 AK 形态（拒绝 sk- 开头）；pop-core 用 POST；响应体脱敏后回传 |
| 阿里云 NLS `40020503 No permission!` | 1 | RAM 子用户加 `AliyunNLSFullAccess` |
| 阿里云 `Gateway:FREE_TRIAL_EXPIRED` | 1 | NLS 控制台开通「录音文件识别极速版」商用版 + 给账号充值 |
| ASR 返回 `vad silent` | 1 | 真机测试 ✅，模拟器不接麦都是静音 |
| 保存报「参数错误」 | 1 | crud `checkCategory` 只认复数集合名（credentials）但客户端传单数（credential）→ 用 `CATEGORY_TO_COLLECTION` 映射兼容 |
| 保存后静默不跳转 | 1 | 列表是 tabBar 页面，不能 `redirectTo` → 改 `switchTab` + storage 传递目标 tab |
| 记录保存成功但查不到（最顽固） | 1 | **云函数侧 `db.collection.add` 不会自动注入 `_openid`**（只有客户端 SDK 会）→ `setMaster` 和 `sanitize` 都显式加上 `_openid: openid` |
| 主密码设立后下次启动又跳回 set 模式 | 1 | 同上，users 集合中主密码记录是孤儿，`where({_openid})` 永远查不到 |

## 备注
- 任何阶段开始前**重读本文件**
- 阶段状态机：`pending → in_progress → complete`
- 重大发现写入 `findings.md`，会话日志写入 `progress.md`
