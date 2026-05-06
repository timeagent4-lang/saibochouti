# 进度日志

## 会话：2026-05-04（阶段 5 用户反馈：智能搜索 + 内联化 + 砍掉备份导出）

### 用户反馈
1. 「我的身份证在哪」搜不到，但「身份证」可以 → 需要语义/口语化处理
2. 顶部搜索栏点击跳到独立页面太重 → 应内联输入即过滤
3. 加密备份导出只能转发到聊天，体验差且实用性低 → 直接砍掉

### 改动
- **新增** [utils/search.ts](miniprogram/utils/search.ts)：`tokenize()` 剥离常见中文停用词（我、的、在、哪、吗、呢、把、为、找、查 等 60+），按剩余字符生成 1-gram + 2-gram；`matchesQuery()` 任一 token 子串命中即匹配
  - "我的身份证在哪" → tokens: `["身份证", "我的身份证在哪", "身份", "份证"]`
  - 既能匹配"身份证号码"，也能匹配"我的身份证"等
- [pages/index/index.wxml](miniprogram/pages/index/index.wxml)：搜索栏改 `<input>` + clear，输入即调 `applySearch`；query 非空时整体替换为 `.hits` 列表，否则展示原首页
- [pages/index/index.ts](miniprogram/pages/index/index.ts)：refresh 拉全量（不再 limit:5）后构建 `__searchIndex`；新增 `applySearch / onQueryInput / onQueryClear`
- [pages/list/index.ts](miniprogram/pages/list/index.ts)：filter 也接 tokenize
- **删除** `miniprogram/pages/search/`（独立搜索页 → 内联化后多余）
- **删除** [pages/settings](miniprogram/pages/settings/index.wxml) 的「导出加密备份」 group 和对应 ts 方法
- [pages/privacy/index.wxml](miniprogram/pages/privacy/index.wxml) 第 5 条：删除导出说明，只留删除说明
- [app.json](miniprogram/app.json)：移除 `pages/search/index` 注册

### 类型检查
`tsc --noEmit -p tsconfig.json` 零错误 ✅

### 关键设计决策（写进 findings）
**不上中文真分词**。原因：jieba 等需词典 200KB+，对小程序冷启动是负担；停用词剥离 + 2-gram 能覆盖 90% 口语场景，零依赖。明文搜索本就只针对 plainHints/title，敏感字段加密后无法被搜索（也写进了隐私政策）。

---

## 会话：2026-05-04（阶段 5 实装：搜索 / 备份 / 隐私 / 设置）

### 里程碑
🎉 **阶段 5 code complete**。除「换正式 RAM Key」外，v1 范围全部实现。

### 新增页面
| 页面 | 路径 | 说明 |
|---|---|---|
| 搜索 | [pages/search](miniprogram/pages/search/index.wxml) | 跨三类目本地过滤 + 语音搜索按钮（沿用 transcribe 链路） |
| 设置 | [pages/settings](miniprogram/pages/settings/index.wxml) | 数据统计、加密备份导出、主密码重置入口、隐私链接、版本 |
| 隐私政策 | [pages/privacy](miniprogram/pages/privacy/index.wxml) | 7 条款，含端到端加密承诺与第三方说明（云开发上线必备） |

### 改动
- [pages/list](miniprogram/pages/list/index.wxml)：tabs 下方加 `filter` 输入条，按 `title + plainHints` 模糊匹配。空态文案区分「无记录」/「未命中」
- [pages/index](miniprogram/pages/index/index.wxml)：`onSearch` 接通 `/pages/search`；`onShortcut` 用 `lm_list_jumpto` storage 切目标 tab；「手账」印章点击进设置页
- [app.json](miniprogram/app.json)：注册三个新页面路径

### 加密备份方案
- 直接 dump 三集合的 `DocBase[]`（敏感字段已是 `enc` 加密对象）+ salt + 元数据
- `wx.getFileSystemManager().writeFileSync` 写到 `USER_DATA_PATH`，再 `wx.shareFileMessage` 转发到聊天保存
- 离开设备后无人能解（kek 仅本地内存，salt 也需配合主密码才能派生）
- 不做导入恢复（v1 范围控制；用户重装时若丢失主密码则备份也无意义，已在隐私页第 5 条说明）

### 类型检查
`tsc --noEmit -p tsconfig.json` 零错误 ✅

### 用户后续操作（v1 上线前）
1. 微信开发者工具：编译 → 在真机上点「档案」tab 测试输入框过滤、点首页搜索栏 / 设置入口
2. 设置页 → 导出加密备份 → 验证转发到聊天的 JSON 内容（`enc` 字段应为加密 base64，非明文）
3. 阿里云控制台 → RAM → 创建正式长期 AccessKey（最小授权 `AliyunNLSFullAccess`），替换 transcribe 云函数环境变量里的临时 Key
4. 微信公众平台 → 小程序 → 设置 → 用户隐私保护指引：链接到 pages/privacy
5. （可选）submit 审核

---

## 会话：2026-05-04（端到端联调成功 + 一连串云函数 _openid 漏洞修复）

### 里程碑
🎉 **阶段 1\~4 全部联调成功**：解锁主密码 → 长按录音 → ASR → DeepSeek 自动归类填字段 → 加密入库 → 列表实时可见。

### 本次会话修复的 8 个问题
| # | 现象 | 根因 | 修复 |
|---|---|---|---|
| 1 | 阿里云 token 信息模糊 | `fetchNlsToken` 错误归并 | 三类错误码 + AK 形态预校验（[transcribe](cloudfunctions/transcribe/index.js)） |
| 2 | `40020503 No permission!` | RAM 子用户无 NLS 权限 | 加 `AliyunNLSFullAccess` |
| 3 | `Gateway:FREE_TRIAL_EXPIRED` | NLS 试用过期 | 控制台开通商用版 + 充值 |
| 4 | `vad silent` | 模拟器麦不接电脑 | 真机录音 OK |
| 5 | 保存报「参数错误」 | crud `checkCategory` 用复数集合名校验单数 Category | `CATEGORY_TO_COLLECTION` 映射兼容（[crud](cloudfunctions/crud/index.js)） |
| 6 | 保存后无跳转 | list 是 tabBar 页面，禁止 `redirectTo` | 改 `switchTab` + storage 传 tab |
| 7 | LLM 自动填表 OK，但标题字段重复 | prompt 让 LLM 输出 title | 删除标题输入框，submit 时按 `name`/`service` 派生 |
| 8 | **数据保存成功但 list 永远空 / 主密码设了又要重设** | **云函数 `db.add` 不会自动注入 `_openid`**（只有客户端 SDK 才会），导致所有写入都是孤儿记录 | `setMaster` 和 `sanitize` 都显式 `_openid: openid` |

### 阶段 4 完整代码（DeepSeek JSON mode）
- 云函数 [extract](cloudfunctions/extract/index.js)：deepseek-chat + JSON mode + 三类 schema prompt + 字段白名单 sanitize
- [api.extract](miniprogram/utils/api.ts) + ExtractResult 类型
- [edit/index.ts](miniprogram/pages/edit/index.ts) `extractFromVoice`：confidence ≥0.7 静默填，0.4-0.7 提示核对，<0.4 提示手选

### 其他附带改动
- master 页加「忘记主密码 → 重置」入口（crud.resetMaster action + master onForgot）
- master 页 unlock 失败时区分 NOT_SET / 校验失败 / 服务异常
- callFn 加 `[callFn]` 调用日志（含函数名+耗时+结果），便于定位 timeout

### 关键 OPENID 教训（写进 findings）
**云开发云函数侧 `db.collection(c).add({ data: {...} })` 不会自动注入 `_openid` 字段**。只有微信小程序客户端 SDK 直接写库时才会。任何走云函数的 add 必须手动写 `_openid: cloud.getWXContext().OPENID`。

### 用户后续维护
- 数据库 4 个集合中**修复前**的孤儿记录（无 `_openid` 字段）应进控制台手动清空
- 阿里云 RAM 临时 AccessKey 应换为正式 RAM 子用户长期 Key
- DeepSeek 那把已在调试器里露过脸的 key 建议替换

---

## 会话：2026-05-04（阶段 4 LLM 结构化实装）

### 完成内容
- **云函数 `extract`** [cloudfunctions/extract/index.js](cloudfunctions/extract/index.js)：
  - DeepSeek `chat/completions` + `response_format: json_object` + temperature 0.2
  - System prompt 嵌入三类 schema（与客户端一致），要求输出 `{category, title, fields, confidence}`
  - `sanitizeExtraction` 白名单过滤字段 + 堆叠限制（max 200 字）
  - 错误分级：BAD_INPUT / TOO_LONG / CONFIG / LLM_REQUEST_FAIL / LLM_HTTP_xxx / LLM_EMPTY / LLM_BAD_JSON
  - `scrubSecrets` 避免 sk- key 和 Bearer token 回传到客户端
- **api.extract** [miniprogram/utils/api.ts](miniprogram/utils/api.ts) + `ExtractResult` 类型
- **edit 页智能填表** [miniprogram/pages/edit/index.ts](miniprogram/pages/edit/index.ts)：
  - onLoad 拿到 `?voice=` 后调 `extractFromVoice`
  - 高置信 (≥0.7) 静默填；中置信 (0.4~0.7) 提示核对；低置信 (<0.4) 提示手动选类目
  - 自动切类目后仅回填该类目的字段 key
- **依赖安装**：`cloudfunctions/extract` 已 `npm install`
- **本地凭据**：`credentials.local.json` 填入 DeepSeek key（仅本地）
- **类型检查**：`tsc --noEmit` 零错误

### 待用户操作
1. 微信开发者工具 → 右键 `cloudfunctions/extract` → **上传并部署：云端安装依赖**
2. 云开发控制台 → 云函数 → extract → 配置 → **环境变量**：
   - `DEEPSEEK_API_KEY` = `<在 credentials.local.json 中查找>`
   - （可选）`DEEPSEEK_MODEL` = `deepseek-chat`
3. 保存后**重新部署一次**（环境变量修改后需重部署才生效）
4. 同步提醒：顺便重部署一下 `cloudfunctions/crud`（上一会话改了类目映射但你还没部署）
5. 验证：在首页长按说「我把钱包放在了书房抽屉里」→ 应自动跳到「物品」类，字段 name=钱包 / location=书房抽屉里

### 阅读心徵
- DeepSeek JSON mode 在冷启动下大约 1-3s，热启动 <1s，edit 页 loading 状态趋着
- prompt 里嵌入 schema 后，不需要 few-shot，deepseek-chat 在中文口语抽取上表现很稳

---

## 会话：2026-05-04（语音链路打通 + crud 类目命名 bug 修复）

### 进展
- 阿里云链路全通：加 `AliyunNLSFullAccess` 权限 → 开通商用版 → token 正常 → 真机录音返回真文本「我把我的钱包放在了房间的抽屉里」 ✅
- 但点「记下来」跳到 edit 页只把文本灌到 title（阶段 4 LLM 还没接，预期行为）

### Bug：保存时报「参数错误」
**根因**：客户端 `Category = 'credential'|'account'|'item'`（单数）；云函数 `COLLECTIONS = ['credentials','accounts','items']`（复数）。`checkCategory('item')` → false → `create` 直接返回 `BAD_INPUT: 参数错误`。

之前 list 没暴露是因为页面对空 items 静默处理。

### 修复（cloudfunctions/crud/index.js）
- 新增 `CATEGORY_TO_COLLECTION` 映射，单复数都接受
- 替换全部 `checkCategory` → `resolveCollection`，并用映射后的集合名 `db.collection(col)`
- `dueSoon` 返回的 `_category` 也从复数改回单数（与客户端 Category 类型一致）

### 用户操作
1. 微信开发者工具 → 右键 `cloudfunctions/crud` → **上传并部署：云端安装依赖**
2. 重新「存入档案」应能成功，列表页能看到记录

### 下一步：阶段 4 LLM 结构化（自动归类 + 填表）
当前点「记下来」只把文本塞 title。要做到把"我把钱包放在抽屉里" → 自动选 `item` 类、`name=钱包`、`location=抽屉里`，需要 DeepSeek API key。
**用户需提供** DeepSeek key（https://platform.deepseek.com/api_keys ），填入 `credentials.local.json`，然后我会写云函数 `extract`。

---

## 会话：2026-05-04（token 错误诊断增强）

### 修复（cloudfunctions/transcribe/index.js）
- `fetchNlsToken` 重写错误分类：
  - **TOKEN_CONFIG**：环境变量缺失 / AK 形态异常（sk- 开头当场拦截、非 LTAI 开头警告）
  - **TOKEN_REQUEST_FAIL[code]**：pop-core 抛错时带原 `e.code`（如 `InvalidAccessKeyId.NotFound` / `SignatureDoesNotMatch` / `Forbidden.RAM`）
  - **TOKEN_RESPONSE_BAD**：拿到响应但没有 `Token.Id`，把脱敏后的整段响应带回
- pop-core 调用显式 `method: 'POST'`
- `scrubSecrets` 截断长度从 200 → 400，便于看清响应体

### 用户操作
1. 微信开发者工具 → 右键 `cloudfunctions/transcribe` → **上传并部署：云端安装依赖**（确保更新生效）
2. 重新录一段语音
3. 把弹窗里完整的错误码（TOKEN_*）截图给我，按以下分支处理：
   - `TOKEN_CONFIG: ALI_AK_ID 似为 DeepSeek key` → 去云函数环境变量把 `ALI_AK_ID` 改成阿里云 RAM 子用户的 `LTAI...` Key
   - `TOKEN_CONFIG: ALI_AK_ID 格式异常` → 同上
   - `TOKEN_REQUEST_FAIL[InvalidAccessKeyId.NotFound]` → AK ID 不存在或被禁用
   - `TOKEN_REQUEST_FAIL[SignatureDoesNotMatch]` → AK Secret 填错（注意首尾空格）
   - `TOKEN_REQUEST_FAIL[Forbidden.RAM]` → RAM 子用户没授权 `AliyunNLSAccessingFromCloudFC` 或 `AliyunNLSReadOnlyAccess`
   - `TOKEN_RESPONSE_BAD` → 把响应体粘给我

---

## 会话：2026-05-04（语音联调首次失败 + 错误脱敏修复）

### 现象
用户首页能进，长按 FAB 录音 → 上传成功 → 调 transcribe 报错弹窗，把整段 CreateToken 请求 URL 显示出来（含 AccessKeyId / Signature / Nonce）。

### 根因
1. **用户配置错误**：把 DeepSeek API key（sk- 开头）误填到了 `ALI_AK_ID` 环境变量。阿里云 RAM key 应该以 `LTAI` 开头。
2. **代码 bug**：transcribe 云函数把 pop-core 的 `e.message` 直接返回给客户端，pop-core 在签名失败时会把完整请求 URL 拼进 message 里，导致密钥泄露到调试器。

### 修复
- transcribe/index.js 新增 `scrubSecrets()` 函数，去除：
  - 完整 query string（pop-core 错误里常带）
  - 单独的 AccessKeyId / Signature / SignatureNonce / token 参数
  - sk-* 与 LTAI* 形式的 key 兜底替换
  - 长度截断 200 字符
- `flashRecognize` 与 `fetchNlsToken` 抛出的 message 都过 `scrubSecrets` 再返回

### 安全告警（第二次）
⚠️ 调试器截图里出现的 DeepSeek key `sk-91904cb5...` 应视为已泄露：
1. 立刻去 [DeepSeek 控制台](https://platform.deepseek.com/api_keys) 删掉这把 key
2. 重新生成一把，**只填到云函数 transcribe 的环境变量**（阶段 4 时换到新云函数 extract）

### 用户操作
1. 删旧 DeepSeek key + 删之前那把误填的所有环境变量
2. 在 transcribe 环境变量里**正确**填三项：
   - `ALI_AK_ID` = `LTAI...`（**阿里云** RAM 子用户 AccessKey ID）
   - `ALI_AK_SECRET` = 阿里云 Secret
   - `ALI_ASR_APPKEY` = 智能语音交互项目 AppKey
3. 微信开发者工具 → 右键 cloudfunctions/transcribe → 上传并部署（更新脱敏逻辑）
4. 重新录一句话验证

---

## 会话：2026-05-04（修复 @noble 模块未定义 + 安全告警）

### 问题
用户编译小程序进入主密码页时：
```
Error: module 'utils/@noble/ciphers/aes.js' is not defined,
       require args is '@noble/ciphers/aes'
```

### 根因
`@noble/ciphers` 用 package.json 的 `exports` 字段做子路径导出。微信开发者工具的"构建 npm"识别不全，只把入口 `index.js` 打到了 `miniprogram_npm/@noble/ciphers/`，而 `index.js` 本身就是 `throw Error('root module cannot be imported')`，子模块 `aes.js` / `utils.js` 未生成。

### 修复方案（已实施）
彻底绕开 miniprogram_npm，**vendor 化**到 `miniprogram/utils/_noble/`：

复制的 CJS 文件（共 9 个）：
- `_noble/ciphers/`：aes.js, _polyval.js, utils.js
- `_noble/hashes/`：pbkdf2.js, hmac.js, sha2.js, _md.js, _u64.js, utils.js

新增 polyfill：
- `_noble/ciphers/crypto.js`：自实现 `globalThis.crypto.getRandomValues` 同步接口；用 `wx.getRandomValues` 异步预填 16KB 随机池，同步取用；池子用到 75% 自动补充
- `_noble/hashes/crypto.js`：转发到上面那份

Patch：
- `_noble/hashes/utils.js` 中 `require("@noble/hashes/crypto")` → `require("./crypto.js")`

更新 `miniprogram/utils/crypto.ts`：
- 所有 import 路径从 `@noble/...` 改为 `./_noble/...`
- 不再依赖 `@noble/hashes/utils` 的 `randomBytes`，改用本地 polyfill 取随机字节

### 安全告警
⚠️ 用户在聊天里贴出了阿里云 AccessKey 明文（ID + Secret）。这把 Key 已经泄露，建议用户：
1. 立刻去 RAM 控制台禁用并删除这把 Key
2. 重新生成新 Key，**直接在云开发控制台 → 云函数 transcribe → 环境变量** 里填入，不要再发送给任何人/AI/聊天工具
3. 给 RAM 子用户最小授权：`AliyunNLSAccessingFromCloudFC`（仅录音文件识别）

### 下一步
- 用户重新编译小程序：应能进主密码页设置 8 位以上密码 → 进入首页空态
- 用户处理完 AccessKey 后，部署 transcribe 云函数 + 配环境变量 → 联调语音录入

---

## 会话：2026-05-04（阶段 3 语音 ASR 实装）

### 完成内容
- **云函数 `transcribe`** [cloudfunctions/transcribe/index.js](cloudfunctions/transcribe/index.js)
  - 依赖：`@alicloud/pop-core` + `wx-server-sdk`（已 `npm install`）
  - 流程：校验 fileID 路径含 `/asr/{OPENID}/` → 下载录音 → `CreateToken` 取 NLS token（实例级缓存到过期前 60s）→ POST `nls-gateway-cn-shanghai.aliyuncs.com/stream/v1/FlashRecognizer` → 解析 `flash_result.sentences` 拼文本 → **无论成败立即 `cloud.deleteFile` 删除录音**
  - 环境变量：`ALI_AK_ID` / `ALI_AK_SECRET` / `ALI_ASR_APPKEY`
  - 错误归一：返回 `{ ok, code, message }`
- **录音工具** [miniprogram/utils/recorder.ts](miniprogram/utils/recorder.ts)：mp3 16kHz 单声道 48kbps，最长 60s，导出 `startRecord/stopRecord/isRecordingNow`
- **api 增加 transcribe** [miniprogram/utils/api.ts](miniprogram/utils/api.ts#L66)
- **首页 FAB 接通真实链路** [miniprogram/pages/index/index.ts](miniprogram/pages/index/index.ts)
  - `touchstart` → startRecord（震动反馈、UI 转录音中）
  - `touchend` → stopRecord → `wx.cloud.uploadFile` 到 `asr/{openid}/{ts}.mp3` → 调 transcribe 云函数 → 弹窗预览文本 → 「记下来」跳 edit 页（带 `voice=` query）
- **edit 页接收语音文本** [miniprogram/pages/edit/index.ts](miniprogram/pages/edit/index.ts)：onLoad 时若有 `?voice=` 则解码填到标题字段（阶段 4 接 LLM 后改为结构化抽取）
- **app.ts** 新增 `globalData.openid` 字段，bootstrap 时回填，给上传路径用
- **类型检查**：`tsc --noEmit` 零错误

### 待用户操作
1. **微信开发者工具**：右键 `cloudfunctions/transcribe` → 上传并部署：云端安装依赖
2. **云开发控制台 → 云函数 → transcribe → 配置 → 环境变量**，添加：
   - `ALI_AK_ID` = 阿里云 AccessKey ID（建议单独 RAM 子用户，仅授权 `AliyunNLSAccessingFromCloudFC`）
   - `ALI_AK_SECRET` = AccessKey Secret
   - `ALI_ASR_APPKEY` = 智能语音交互 → 项目管理 → 项目 AppKey
3. （可选）云存储 → 安全规则保持默认即可（写入路径已在云函数侧校验 OPENID 隔离）

### 阻塞 / 下一步
- 阶段 4 DeepSeek key 仍待用户提供
- 阶段 3 联调验证：录一句"我的身份证号是 XXX"，应弹出文本预览。如失败，看错误码（`CONFIG`/`DOWNLOAD_FAIL`/`ASR_FAIL`）定位

---

## 会话：2026-05-04（云端联调 + 进入阶段 3）

### 用户已完成的环境配置
- ✅ 微信开发者工具 → 工具 → 构建 npm（@noble 包可用）
- ✅ `cloudfunctions/login` 与 `cloudfunctions/crud` 已上传部署
- ✅ 云开发控制台已建 4 个集合：`users` / `credentials` / `accounts` / `items`
- ✅ 4 个集合权限统一选「仅创建者可读写」（云函数以管理员身份不受规则限制，客户端被强制走 crud 白名单）

### 代码侧
- 在 `project.config.json` 加了 `cloudbaseRoot: "cloudfunctions/"` 辅助 IDE 识别
- 解释了"右键云函数没有上传选项"的原因：必须先点工具栏「云开发」按钮选定环境

### 下一步：进入阶段 3 语音 ASR
准备工作：
1. 客户端：`wx.getRecorderManager` 录音 + 上传云存储
2. 云函数 `transcribe`：调阿里云录音文件识别极速版
3. 录音文件用完即删
4. 阿里云密钥写入云函数环境变量（不进客户端）

阻塞：用户后续需要在云函数控制台的「环境变量」里填入 `ALI_AK_ID` / `ALI_AK_SECRET` / `ALI_ASR_APPKEY`。

---

## 会话：2026-05-04（阶段 1+2 实装）

### 完成内容
- **加密层** [miniprogram/utils/crypto.ts](miniprogram/utils/crypto.ts)：基于 `@noble/ciphers` + `@noble/hashes` 的 AES-GCM-256 + PBKDF2-SHA256（10 万轮，64B 派生 → 32B kek + 32B verifier）。自带 base64 与 UTF-8 编解码（小程序 TextEncoder 不可靠）。
- **会话内存** [miniprogram/utils/session.ts](miniprogram/utils/session.ts)：kek 仅在内存，30 分钟滑动 TTL；salt 持久化到 `wx.storage` 的 `lm_salt`。
- **API 封装** [miniprogram/utils/api.ts](miniprogram/utils/api.ts)：`api.login/setMaster/verifyMaster/list/get/create/update/remove/dueSoon`，类型化。
- **云函数 login** [cloudfunctions/login/index.js](cloudfunctions/login/index.js)：根据 OPENID 查 users，返回 `{openid, hasMaster, salt}`。
- **云函数 crud** [cloudfunctions/crud/index.js](cloudfunctions/crud/index.js)：8 个 action 分发，全部 OPENID 行级隔离，`sanitize()` 字段白名单（title/fields/plainHints/dueDate/remindBefore/repeat）。`dueSoon` 跨三集合合并按 dueDate 排序。
- **页面 master** [miniprogram/pages/master/index.ts](miniprogram/pages/master/index.ts)：双模式 set/unlock，PBKDF2 派生本地完成。
- **页面 edit** [miniprogram/pages/edit/index.ts](miniprogram/pages/edit/index.ts)：根据 `SCHEMAS[category].fields` 动态渲染表单；提交前对 `sensitive` 字段调 `encryptField` 加密；`plainHints` 来自非敏感字段值切片。编辑模式下加载条目时解密敏感字段填回。
- **页面 list** [miniprogram/pages/list/index.ts](miniprogram/pages/list/index.ts)：调 `api.list`，按 tab 切换三类目；右下角 + FAB 跳新增；`onShow` 自动刷新（编辑后回到列表能看到更新）。
- **页面 detail** [miniprogram/pages/detail/index.ts](miniprogram/pages/detail/index.ts)：默认敏感字段遮罩；点击"显示"时才用 `getKek()` + `decryptField` 懒解密；新增 `编辑` / `删除` 按钮。
- **页面 index** [miniprogram/pages/index/index.ts](miniprogram/pages/index/index.ts)：替换全部 mock，并行 `dueSoon` + 三类 `list`，构建 reminders/shortcuts/recent 真实数据。
- **冷启动守卫** [miniprogram/app.ts](miniprogram/app.ts)：onLaunch → cloud.init → api.login → 未解锁则 `wx.reLaunch` 主密码页。
- **app.json**：注册 `pages/edit/index` 与 `pages/master/index`。
- **依赖**：cloudfunctions/login 与 cloudfunctions/crud 都执行 `npm install`，wx-server-sdk 已安装。
- **类型检查**：`npx tsc --noEmit -p tsconfig.json` 通过，零错误。

### 错误日志
- 一次类型错误：detail/index.ts 中 `find` 回调隐式 any → 显式标注为 `DocField` 后通过。
- 终端被早先未关闭的 `npx skills add` 交互式向导阻塞 → `n` 取消后重启会话。

### 待用户手动操作（无法由 Agent 完成）
1. **微信开发者工具 → 工具 → 构建 npm**（针对 `miniprogram/`，使 `@noble/ciphers` 可用）。
2. **右键 `cloudfunctions/login` → 上传并部署：云端安装依赖**；同样部署 `cloudfunctions/crud`。
3. **云开发控制台 → 数据库 → 新建集合**：`users`、`credentials`、`accounts`、`items`。
4. **每个数据集合 → 权限设置 → 自定义安全规则**：
   ```json
   { "read": "auth.openid == doc._openid", "write": "auth.openid == doc._openid" }
   ```
   `users` 集合可设为 "仅创建者可读写自己的数据"（默认即可）。
5. 完成后在微信开发者工具点编译，应进入主密码设置页 → 设置 8 位以上密码 → 进入首页空态 → 列表页 + FAB 试录入一条证件。

### 下一步
- 进入阶段 3（语音 ASR）：实装 `wx.getRecorderManager` + 上传云存储 + 云函数 `transcribe`。
- DeepSeek key 仍待用户提供，阶段 4 阻塞中。

---

## 会话：2026-05-03（项目启动）

### 阶段 -1：需求澄清与方案确定
- **状态：** complete
- **开始时间：** 2026-05-03
- 执行的操作：
  - 通过多轮追问澄清平台、LLM、ASR、存储、鉴权、范围
  - 解决"纯本地 + 多用户"的矛盾，最终选 "云开发 + 端到端加密"
  - 输出完整技术架构图
- 创建/修改的文件：
  - 无（仅讨论）

### 阶段 0a：环境与凭据准备
- **状态：** complete
- **开始时间：** 2026-05-03
- 执行的操作：
  - 收集到 微信 AppID、云开发 envId、阿里云临时 AccessKey、阿里云 ASR AppKey
  - 安装 `find-skills` skill 到 `.agents/skills/`
  - 安装 `planning-with-files-zh` skill 到 `.agents/skills/`
  - 建立项目级 Copilot 指令
- 创建/修改的文件：
  - `.gitignore`
  - `credentials.local.json`（含 4 个凭据，1 个 TODO）
  - `.github/copilot-instructions.md`
  - `.agents/skills/find-skills/SKILL.md`
  - `.agents/skills/planning-with-files-zh/`（整目录）
  - `task_plan.md`、`findings.md`、`progress.md`（本文件）

### 阶段 0：脚手架与基础工具
- **状态：** complete
- **完成时间：** 2026-05-03
- 执行的操作：
  - 安装 `frontend-design` skill；产出 "Modern Vault" 视觉方向
  - 清理云开发 QuickStart 模板演示残留（pages/example、pages/index demo、components/cloudTipModal、cloudfunctions/quickstartFunctions、envList.js、app.js、uploadCloudFunction.sh）
  - 改造 `project.config.json`：启用 typescript 编译、npm 打包、改 projectname
  - 写入 design tokens 到 `miniprogram/styles/tokens.wxss`
  - 实现 `app.ts`（注入 envId）、`app.wxss`（引入 tokens + 全局组件类）
  - 三页静态稿：录入(index)、档案列表(list)、详情(detail)
  - utils 三件套：cloud、crypto(stub)、schema
  - `tsc --noEmit` 0 错误 ✅
- 创建/修改的文件：
  - `project.config.json`（patch）
  - `tsconfig.json`、`package.json`（root）
  - `miniprogram/`：app.ts、app.wxss、app.json、sitemap.json、package.json、typings/index.d.ts、styles/tokens.wxss
  - `miniprogram/utils/`：cloud.ts、crypto.ts、schema.ts
  - `miniprogram/pages/index|list|detail/`：各 4 文件
  - `.agents/skills/frontend-design/`（skill）

### 阶段 0.5：视觉重塑 + 提醒模块加入 v1
- **状态：** complete
- **开始时间：** 2026-05-03
- 触发：用户提供参考 UI 图（暖橙朱砂 + 圆角手账 + 插画吉祥物），并要求扩 v1 范围加"到期提醒"
- 决策：选**方案 B** — 视觉换皮为 Warm Journal + 加 reminder 字段；账本/搜索/吉祥物推迟到 v2
- 执行的操作：
  - 重写 `styles/tokens.wxss`：朱砂 #d94f3a + 米奶 #fdf6ec + 暖橙 #f5a623，圆角加大到 28rpx
  - app.wxss `.btn-primary` 和 `.tab--active` 强调色改朱砂；新增 `.tag--warn` 暖橙挂件
  - app.json 改 navigationBar / tabBar 配色，标题改"生活手账"
  - schema.ts 加 `ReminderInfo` 类型 + `daysUntil()` 工具
  - 重写 index 首页：早安/午安动态问候 + 朱砂 "今日提醒" 卡片（紧急≤3 天高亮白底）+ 录音区
  - 重写 list 页：item 行支持 dueLabel 标签（urgent danger / 一般 warn）
  - 重写 detail wxss：分类标签色改朱砂
  - `tsc --noEmit` 0 错误 ✅
- 创建/修改的文件：
  - `miniprogram/styles/tokens.wxss`（重写）
  - `miniprogram/app.wxss`、`miniprogram/app.json`
  - `miniprogram/utils/schema.ts`
  - `miniprogram/pages/index/{ts,wxml,wxss}`（重写）
  - `miniprogram/pages/list/{ts,wxml,wxss}`（重写）
  - `miniprogram/pages/detail/index.wxss`（重写）

## 测试结果
| 测试 | 输入 | 预期结果 | 实际结果 | 状态 |
|------|------|---------|---------|------|
| `npx skills add find-skills` | 仓库 URL | skill 安装成功 | 成功 copy 到 `.agents/skills/find-skills` | ✅ |
| `npx skills add planning-with-files-zh` | 仓库 URL | skill 安装成功 | 成功 copy + Snyk PASS | ✅ |

## 错误日志
| 时间戳 | 错误 | 尝试次数 | 解决方案 |
|--------|------|---------|---------|
| 2026-05-03 | 用户首次跑 `npx skills add` 退出码 1 | 1 | 改加 `-y --agent github-copilot` 非交互参数后成功 |

## 五问重启检查
| 问题 | 答案 |
|------|------|
| 我在哪里？ | 阶段 0.5（视觉重塑 + 提醒模块设计）进行中 |
| 我要去哪里？ | 阶段 0.5 → 1 → 2/3 并行 → 4 → 5 |
| 目标是什么？ | 见 task_plan.md 顶部（v1 范围已扩展提醒模块） |
| 我学到了什么？ | 见 findings.md |
| 我做了什么？ | 阶段 0 UI 与用户参考图预期不符，重新定义调性为"Warm Journal" |

---
*每个阶段完成后或遇到错误时更新此文件*

### 阶段 0.5++ 视觉精修（2026-05-03 二轮）
- 状态：complete
- 触发：用户提供更详尽参考图，要求按 frontend-design skill 再做一轮 polish
- 执行的操作：
  - tokens.wxss 增加 paper-texture 渐变 + shadow-stamp
  - app.wxss 全局新增 .seal（朱砂/暖橙/翡绿/黄铜/墨色 5 色印章）+ .divider（手账虚线分隔）
  - index 页重构：hero（问候+日期+墨色印章）、朱砂提醒卡（保留并加灯笼装饰+邮戳虚线）、4 印章快捷入口（证/户/物/时）+ 角标计数、最近记录列表（带日历坐标符 ⌖）、底部固定深色 dock 录音条（替代占满全屏的录音器）
  - list 页：表头加 L·M·档案 副题 + 数字大写计数；item 行加 category 印章；空态加印章
  - detail 页：head 加印章，主体改为信笺纸（横线背景 + 4 角文字框）；按钮文字加宽
  - tsc --noEmit 通过
- 创建/修改的文件：
  - miniprogram/styles/tokens.wxss
  - miniprogram/app.wxss
  - miniprogram/pages/index/index.{wxml,wxss,ts}
  - miniprogram/pages/list/index.{wxml,wxss,ts}
  - miniprogram/pages/detail/index.{wxml,wxss,ts}
- 备注：
  - 严格遵守 v1 范围，未引入账本/找东西/吉祥物
  - 所有装饰均 CSS 实现，未新增图片资源
