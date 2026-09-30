# QQ / 微信机器人 CDP 验证流程

> 适用范围：IDE Yuna `设置 → 机器人` 面板的 QQ Bot 与微信 WeChat 机器人，从**绑定**到**收发消息**的端到端验证。
> 配套实现记录见 `docs/idea/bot-qq-wechat-integration/bot-qq-wechat-integration.md`。
> 调试基础设施（端口、就绪探测、驱动脚本用法）见 `docs/agent-debug.md`，本文只补机器人链路特有的流程与判定标准。

---

## 〇、验证分层与准入

| 层 | 名称 | 是否需要真实凭据 | 能证明什么 |
|---|---|---|---|
| L0 | 静态门控 | 否 | 类型 / 单测 / 注释规范无回归 |
| L1 | 面板呈现 | 否 | QQ / 微信入口真实存在且可点击 |
| L2 | QQ 绑定落库 | **需 QQ 开放平台 AppID/Secret** | 配置写入正确 + 适配器已启动 |
| L3 | 微信扫码落库 | **需可扫码的微信号** | 二维码可扫 + 凭据落盘正确 |
| L4 | 出站发送模式 | 否（读代码 + 单测） | 非流式渠道能真正把正文发出去 |
| L5 | 重启恢复 | 承 L2/L3 | 重启后机器人自动重连 |
| L6 | 端到端收发 | **需真实 QQ/微信对端** | 消息进模型并把回复发回对端 |

> **重要**：L0–L5 全部通过**不等于**链路可用。L6 才是「用户视角的能用」的唯一证明。
> 若只能做到 L5，必须在验收结论中明确写出「收发未实机验证」。

### 前置依赖

| 依赖 | 用途 | 获取方式 |
|---|---|---|
| QQ 开放平台应用 | L2 / L6 | 开放平台创建机器人，拿到 AppID + ClientSecret，并开通 C2C/群消息接收权限 |
| 可扫码微信号 | L3 / L6 | 任意可扫码的个人号（注意与 openclaw 侧互斥，见 L3 备注） |
| 至少一个可用模型 | L6 | `设置 → 模型` 中已配置并可调用；否则入站后模型会失败 |

---

## 一、启动调试会话

Bots 面板属于 IDE 窗口，必须用 **IDE 专属会话**（不启主窗口，开销更低）：

```bash
pnpm start:debug:ide
```

该命令为长驻进程，日志重定向到 `output-debug-ide.txt`。**非阻塞启动**，随后轮询就绪文件：

```
node_modules/.cache/yuna-debug/ready-ide.json
```

| 字段 | 含义 | 本流程用途 |
|---|---|---|
| `pid` | 主进程 PID | 存活校验 + 判断重启是否完成 |
| `mode` | 固定为 `ide` | 确认拿到的是 IDE 会话而非主窗口会话 |
| `cdpPort` | 渲染进程 CDP 端口（默认 9223） | `cdp-driver --port` |
| `servePort` | nodeServer 实际监听端口（可能漂移） | 全部 HTTP 断言以此为准 |
| `startedAt` | 就绪时间 | 记录基线 |

**就绪判定**：`pid` 连续两次采样（约 5 秒）不变，才发起 CDP 连接。主进程改动触发重启时，文件会消失再出现，期间不可连接。

### 会话重置（避免脏配置干扰）

调试实例的 userData 是隔离的 `node_modules/.cache/yuna-debug-userdata-ide`，其中含 SQLite 与 electron-store。复现「重启恢复」类问题前建议先清干净：

```bash
rm -rf node_modules/.cache/yuna-debug-userdata-ide
```

---

## 二、连通性前置检查

```bash
# 1) 窗口发现（应见 IDE 窗口 target）
node scripts/cdp-driver.mjs list --port 9223

# 2) 页面分析（确认 React 已挂载，非空白）
node scripts/cdp-driver.mjs analyze --port 9223
```

若 `analyze` 返回空 UI，属已知启动时序偶发问题，执行 `eval "location.reload()"` 后 `wait 3000` 再试。

nodeServer 存活探测**不要用 `/api/health`**（无此路由），用任一轻量真实 RPC：

```bash
curl -X POST http://127.0.0.1:<servePort>/api/ide/settings-actions/rpc \
  -H "Content-Type: application/json" \
  -d '{"action":"settings:botChannelStatus","args":[{"items":[]}],"yunaWinId":""}'
```

期望返回 `{"ok":true,"statuses":[]}`。

---

## 三、L0 · 静态门控

```bash
# 类型（渲染器 + 主进程）
node node_modules/@typescript/native-preview/bin/tsgo --noEmit -p tsconfig.main.json
node node_modules/@typescript/native-preview/bin/tsgo --noEmit -p tsconfig.renderer.json

# 注释溯源 / 规范 / 依赖放置
pnpm run rules:check

# 机器人链路相关单测
npx jest src/main/utils/nodeServer/server/channels/ \
         src/main/utils/nodeServer/server/ideAsync/__tests__/botChannelBridgeCore.test.ts \
         src/main/utils/nodeServer/server/ideAsync/__tests__/botChannelStartupContract.test.ts \
         src/main/utils/nodeServer/server/ideAsync/__tests__/settingsActionsRpc.botChannels.test.ts \
         src/main/utils/aiRuntime/ide/chat/__tests__/botRuntimeCore.test.ts
```

**判定**：机器人相关文件零错误、全部套件通过即通过。

> 若全量门控报红而机器人文件无错，先确认是否命中并行在途文件：
> `git diff --stat <可疑文件>` 若上千行增删，即为他人未完成的改动，不属本链路回归。

---

## 四、L1 · 面板呈现验证

### 4.1 打开设置并进入机器人页

```bash
node scripts/cdp-driver.mjs click --port 9223 "button:text 设置"
node scripts/cdp-driver.mjs wait --port 9223 600
# 侧栏按文本点「机器人」
node scripts/cdp-driver.mjs click --port 9223 "button:text 机器人"
node scripts/cdp-driver.mjs wait --port 9223 800
```

### 4.2 断言六张平台卡片

```bash
node scripts/cdp-driver.mjs eval --port 9223 \
"Array.from(document.querySelectorAll('.ref-settings-bots-platform-card strong')).map(e=>e.textContent.trim()).join('|')"
```

**期望**：包含 `QQ` 与 `微信`，且平台总数为 6（Telegram / Slack / Discord / 飞书 / QQ / 微信）。

> 卡片与平台下拉都由 `PLATFORM_META` 驱动，新增平台自动出现，无需额外接线。若缺 QQ/微信，说明 `PLATFORM_META` 或 i18n 缺项。

### 4.3 视觉取证

```bash
node scripts/cdp-driver.mjs screenshot --port 9223 node_modules/.cache/yuna-debug/bots-panel.png
```

确认：QQ 卡片主色为 `#12b7f5`、微信为 `#07c160`；栅格为 3×2 或 6×1 自适应，无溢出。

---

## 五、L2 · QQ 绑定链路验证

### 5.1 经 UI 创建

```bash
# 点 QQ 卡片 → 打开编辑弹窗
node scripts/cdp-driver.mjs click --port 9223 ".ref-settings-bots-platform-card:nth-of-type(5)"
node scripts/cdp-driver.mjs wait --port 9223 600

# 填写名称与凭据
node scripts/cdp-driver.mjs fill --port 9223 ".ref-settings-bot-modal input[type='text']" "验证QQ机器人"
node scripts/cdp-driver.mjs fill --port 9223 ".ref-settings-bot-modal input[type='password']" "<你的ClientSecret>"
node scripts/cdp-driver.mjs wait --port 9223 300
```

若 AppID 与 Secret 是两个独立输入框，按 DOM 顺序用 `nth` 精确选中：

```bash
node scripts/cdp-driver.mjs fill --port 9223 ".ref-settings-bot-modal .ref-settings-field:nth-of-type(1) input" "<AppID>"
node scripts/cdp-driver.mjs fill --port 9223 ".ref-settings-bot-modal .ref-settings-field:nth-of-type(2) input" "<ClientSecret>"
```

**必填校验断言**（先不填凭据直接保存）：

```bash
node scripts/cdp-driver.mjs click --port 9223 ".ref-settings-bot-modal-foot .is-primary"
node scripts/cdp-driver.mjs wait --port 9223 800
node scripts/cdp-driver.mjs eval --port 9223 "!!document.querySelector('.ref-settings-bot-modal')"
```

**期望**：`false`（弹窗已关闭说明允许保存 → 校验失效）或弹窗仍在且有错误提示。正确行为是**必填缺失时不产生渠道记录**（由 L2.2 的落库断言兜底）。

### 5.2 落库断言（关键）

```bash
curl -X POST http://127.0.0.1:<servePort>/api/ai/channels/list \
  -H "Content-Type: application/json" \
  -d '{}'
```

在返回的 `channels` 中定位 `channelType == "qq"` 的账号，逐字段断言：

| 字段 | 期望值 | 失败含义 |
|---|---|---|
| `accountId` | 以 `bot-` 开头 | 面板未按 bot 命名空间落库，`botChannelStatus` 过滤不到 |
| `status` | `connected` | 适配器未启动（凭据错或 `startChannel` 抛错） |
| `enabled` | `true` | `isActive` 未随配置写入 |

**账号 id 必须是 `bot-` 前缀** —— `readCurrentBots` 与 `botChannelStatus` 都靠 `startsWith('bot-')` 过滤，非该前缀的记录面板完全看不见。

### 5.3 状态徽标断言

```bash
node scripts/cdp-driver.mjs eval --port 9223 \
"Array.from(document.querySelectorAll('.ref-settings-bot-runtime')).map(e=>e.className+'|'+e.textContent.trim()).join(' ;; ')"
```

**期望**：`is-running` + 「运行中」。

> 徽标只有三态语义：`running` / `stopped` / `error`。
> **未绑定 Agent 或模型时必须是「运行中」而非异常态** —— 两者均为可选项，未绑定会回落到渠道默认人设与全局默认模型。若看到「未绑定模型」，说明状态判定回退了。

### 5.4 启动日志取证

```bash
grep -E "ChannelRegistry|ChannelInit" output-debug-ide.txt | tail -30
```

**期望**：`[ChannelInit] 渠道管理初始化完成`，且无「渠道启动失败」。

若出现 `渠道启动失败: qq/...`，错误信息已含原因（凭据失效 / 网络不通），直接据此定位。

### 5.5 失败态取证

临时填入错误 Secret 再保存，可验证 `error` 态与错误摘要链路：

```bash
node scripts/cdp-driver.mjs eval --port 9223 \
"Array.from(document.querySelectorAll('.ref-settings-bot-runtime')).map(e=>e.className).join('|')"
```

**期望**：含 `is-error`；同时面板错误摘要区应有文案（取自渠道日志缓冲最近一条 error）。

---

## 六、L3 · 微信扫码链路验证

### 6.1 触发扫码

```bash
node scripts/cdp-driver.mjs click --port 9223 ".ref-settings-bots-platform-card:nth-of-type(6)"
node scripts/cdp-driver.mjs wait --port 9223 600
node scripts/cdp-driver.mjs click --port 9223 "button:text 扫码登录"
node scripts/cdp-driver.mjs wait --port 9223 2500
```

### 6.2 二维码渲染断言（核心）

```bash
node scripts/cdp-driver.mjs eval --port 9223 \
"(()=>{const i=document.querySelector('.ref-settings-bot-modal img');if(!i)return 'NO_IMG';return i.src.slice(0,22)+'|'+i.naturalWidth+'x'+i.naturalHeight;})()"
```

**期望**：`data:image/png;base64,|<正数>x<正数>`，`naturalWidth > 0`。

> `naturalWidth == 0` 说明 dataURL 不是合法 PNG，界面会显示破图。
> 二维码内容可扫性由单测 `wechatBotQrDecode.test.ts` 的**往返解码**保证（解 PNG → 读矩阵 → 反交织 → RS 校验 → 还原原文，含中文），不依赖人工扫码即可判定编码正确。

### 6.3 后端直连扫码会话（绕过 UI 断言 RPC 本身）

```bash
# 启动扫码，拿 sessionKey
curl -X POST http://127.0.0.1:<servePort>/api/ide/settings-actions/rpc \
  -H "Content-Type: application/json" \
  -d '{"action":"settings:wechatBotStartScan","args":[{"integrationId":"bot-wx-verify"}],"yunaWinId":""}'
```

**期望**：`{"ok":true,"sessionKey":"bot-wx-verify:<uuid>","qrDataUrl":"data:image/png;base64,..."}`

轮询状态（用上一步的 sessionKey）：

```bash
curl -X POST http://127.0.0.1:<servePort>/api/ide/settings-actions/rpc \
  -H "Content-Type: application/json" \
  -d '{"action":"settings:wechatBotPollStatus","args":[{"sessionKey":"<上一步的sessionKey>"}],"yunaWinId":""}'
```

| 返回 `stage` | 含义 | 期望动作 |
|---|---|---|
| `waiting` | 等待扫码 | 继续轮询或直接用手机扫 |
| `confirmed` | 登录成功 | 响应含 `credentials{botId,botToken,baseUrl,userId}` |
| `cancelled` | 会话已取消/结束 | 重新发起扫码 |
| `idle` | 会话不存在 | 检查 sessionKey 是否过期（会话 TTL 5 分钟） |

**注意 `credentials` 是一次性消费**：读取后立即从会话表清除，重复轮询同一 sessionKey 会拿到 `idle`。这是防重复使用凭据的设计，不是 bug。

### 6.4 扫码成功后断言

1. 弹窗状态文案变为「登录成功」，「完成」按钮由 disabled 变为可用
2. 关闭弹窗后，编辑区的登录徽标由「未登录」变为「已登录」
3. 保存（**会弹互斥确认框**，`window.confirm`）：

```bash
# 确认框是原生弹窗，CDP 的 Page 事件不接管，需在弹出瞬间手动确认，
# 或在 eval 中临时覆写 window.confirm 返回 true 以完成自动化：
node scripts/cdp-driver.mjs eval --port 9223 "window.__origConfirm=window.confirm;window.confirm=()=>true;'patched'"
```

> 覆写后请在验证结束恢复：`eval "window.confirm=window.__origConfirm;delete window.__origConfirm"`

4. 落库断言（同 L2.2，改为 `channelType == "wechat"`）：

| 字段 | 期望值 |
|---|---|
| `status` | `connected` |
| `accountId` | `bot-` 前缀 |

5. 账号态落盘位置（**与 openclaw 完全隔离**的关键取证）：

```
node_modules/.cache/yuna-debug-userdata-ide/channels/wechat-bot/accounts.json
node_modules/.cache/yuna-debug-userdata-ide/channels/wechat-bot/accounts/<botId>.json
```

**断言**：上述路径存在，且 `~/.openclaw/openclaw-weixin/` **无任何文件变动**。这是「用户可给 openclaw 和 IDE 各自单独配置」这一需求的核心取证点。

### 6.5 互斥提示验证

开启微信机器人保存时，确认框文案应说明「其他客户端的登录会被挤下线」。

> 未采用「读取 openclaw 账号态检测冲突」方案 —— 那需要侵入对方目录读登录态，代价大于收益。此处为**告知型提示**而非**检测型拦截**，属产品既定决策。

---

## 七、L4 · 出站发送模式验证

### 7.1 为什么必须验

`ChannelAdapter.update()` 仅部分渠道实现。未实现消息编辑的渠道若走流式路径，`startStream` 只会发出一条**空消息**，后续 `update` 全部被忽略 —— 用户**收不到任何回复正文**，但机器人看起来一切正常。这是本链路最隐蔽的故障。

### 7.2 静态取证

```bash
npx jest src/main/utils/nodeServer/server/channels/__tests__/channelOutboundModeCore.test.ts
```

**期望**：全部通过。该套件锁定两件事：出站按能力声明分流；`update()` 为空实现的渠道（QQ / 微信）必须声明 `supportsStreaming: false`。

### 7.3 运行时取证（需 L6 环境）

观察出站是否只发一条完整消息：

```bash
grep -E "outboundChunkCollector|collectAndSend" output-debug-ide.txt | tail -20
```

**期望**：QQ / 微信走 `collectAndSend` 分支；不应出现 `startStream` 后紧跟空 `finishStream` 的组合。

---

## 八、L5 · 重启恢复验证

### 8.1 为什么必须验

渠道配置存在**两处存储**：SQLite `agentChannel` 表（面板写入的主存储）与 electron-store 快照。启动期若只读后者，面板保存的 bot 在重启后不会被恢复，表现为「面板显示已配置但机器人离线」。

### 8.2 恢复决策静态验证

```bash
npx jest src/main/utils/nodeServer/server/channels/__tests__/channelRestoreCore.test.ts
```

**期望**：全通过。覆盖 SQLite 覆盖快照、停用项不启动、未注册类型跳过、agentId 列优先、脏数据剔除。

### 8.3 实机重启验证

在已完成 L2 或 L3（机器人在线）的前提下：

1. 记录当前在线态：

```bash
curl -X POST http://127.0.0.1:<servePort>/api/ai/channels/list \
  -H "Content-Type: application/json" -d '{}'
```

2. 改一个 `src/main` 下文件触发主进程优雅重启（或直接终止进程后重跑 `pnpm start:debug:ide`）
3. 轮询 `ready-ide.json` 重新出现（`pid` 连续两次采样不变）
4. 重新断言（CDP 需重连，`--port 9223`）：

```bash
curl -X POST http://127.0.0.1:<servePort>/api/ai/channels/list \
  -H "Content-Type: application/json" -d '{}'
```

**期望**：重启前在线的账号，重启后 `status` 仍为 `connected`。

5. 恢复日志取证：

```bash
grep -E "渠道恢复完成|无适配器实现|渠道启动失败" output-debug-ide.txt | tail -10
```

**期望**：`渠道恢复完成：可启动 N 个，配置缓存 M 个`，且无「渠道启动失败」。

### 8.4 反向用例

| 场景 | 期望 |
|---|---|
| 把某 bot 开关关掉后重启 | 该账号 `status` 为 `disconnected`，但仍出现在列表中（配置保留） |
| 配置一个未注册的渠道类型 | 日志出现「N 个渠道类型无适配器实现，已跳过启动」，不崩溃 |

---

## 九、L6 · 端到端收发验证

**这是唯一能证明「用户可以直接用」的层级。** 前置：L2 或 L3 已通过 + 至少一个可用模型。

### 9.1 QQ

1. 用另一个 QQ 号向机器人发私聊（或在群里 `@机器人`）
2. 观察入站日志：

```bash
grep -E "ChannelRegistry|streamChat" output-debug-ide.txt | tail -20
```

**期望**：能看到入站处理，且**无**「无可用渠道配置」「用户未在白名单内」的告警。
若出现「用户未在白名单内」，说明配了 `allowedReplyUserIds` 但对端 id 不在其中。

3. 观察对端是否收到**非空**回复（对应 L4）

### 9.2 微信

1. 保持扫码登录态，向机器人发消息
2. 长轮询日志：

```bash
grep -E "WechatBotAdapter" output-debug-ide.txt | tail -20
```

**期望**：入站处理无异常；无「处理入站消息失败」。

### 9.3 bot_meta 生效验证

面板里配置了「自定义人设 / Skill / 用户白名单 / 工作目录 / 绑定模型 / 绑定 Agent」时，逐项确认生效：

| 面板配置 | 生效判定 |
|---|---|
| 自定义人设 | 机器人回答口吻与人设一致；Agent 未绑定时该项为**最高优先级** |
| Skill 列表 | 机器人能按该技能回答 |
| 用户白名单 | 非白名单 id 发言时日志出现「用户未在白名单内」且机器人不回复 |
| 工作目录 | 回答体现目录约束 |
| 绑定模型 | 日志中模型调用与面板所选一致 |
| 绑定 Agent | 工具调用可用（Agent 提供工具与 MCP）；档位决定无头会话下可执行的操作范围 |

> 提示词优先级：`bot 自定义人设 > 绑定 Agent 人设 > 渠道默认兜底`。
> 档位映射：`bypassPermissions → permissive`、`acceptEdits/auto → readonly_auto`、`plan/default → strict`；未绑定 Agent 时沿用缺省 `readonly_auto`。

### 9.4 消息能力边界（预期行为，非缺陷）

- **微信不支持流式**：回复一次性发出
- **微信不支持文件附件**：微信侧不提供下载地址，文件名以文本线索形式交给模型（`[用户发送了 N 个文件: ...]`）
- **连接测试**：QQ / 微信点测试返回「暂不支持该平台」（已确认后续统一处理，本次范围内不改）

---

## 十、取证矩阵

每一项都必须**同时**取到「主进程状态」与「DOM 表现」两侧证据，缺一不可 —— 这是 `docs/agent-debug.md` 记录的实测教训（曾因用空 `yunaWinId` 导致审批卡不渲染而误判 UI 未刷新）。

| 层 | 主进程取证 | DOM 取证 |
|---|---|---|
| L1 | — | 平台卡片文本含 QQ/微信 |
| L2 | `channels/list` 字段 + `ChannelRegistry` 日志 | 徽标 `is-running` |
| L3 | `wechatBotStartScan` 响应 + 账号态文件 | `<img>` 存在且 `naturalWidth > 0` |
| L4 | `collectAndSend` 日志 | — |
| L5 | 重启后 `channels/list` + 恢复日志 | 徽标 `is-running` |
| L6 | 入站/出站日志 | 对端实际收到回复 |

---

## 十一、故障排查

| 现象 | 最可能原因 | 定位手段 |
|---|---|---|
| 面板看不到刚建的 bot | `accountId` 未以 `bot-` 开头 | 查 SQLite 记录（`channels/list`） |
| 徽标一直「已停止」 | 适配器未启动 | `grep 渠道启动失败 output-debug-ide.txt`；凭据是否有效 |
| 徽标「运行异常」 | 启动失败但已有错误日志 | 面板错误摘要；`POST /api/ai/channels/logs` |
| 重启后变「已停止」 | 恢复逻辑未覆盖该记录 | `grep 渠道恢复完成`；确认记录已落 SQLite 且 `isActive` 为 true |
| 日志「无可用渠道配置」 | 入站时找不到配置 | 确认该渠道类型在「支持平台清单」内 |
| 日志「用户未在白名单内」 | 配了用户白名单且对端不在其中 | 面板清空白名单或补 id |
| 机器人能收消息但对端只收到空消息 | 出站走了流式但 `update()` 未实现 | 查 L4；确认该渠道 `supportsStreaming` 为 false |
| 二维码不显示 / 破图 | dataURL 非法 PNG | L3.2 看 `naturalWidth`；跑 `wechatBotQrDecode` 单测 |
| 扫码一直「等待扫码」 | 会话未确认 | 确认二维码未过期（TTL 5 分钟，过期自动刷新，最多 3 次） |
| 扫码后取凭据拿到 `idle` | 凭据已被一次性消费 | 重新发起扫码；这是防重复使用的设计 |
| `analyze` 返回空 UI | 启动时序偶发 | `eval "location.reload()"` 后 `wait 3000` |
| nodeServer 请求 404 | 漏了 `/api` 前缀 | 路径须为 `/api/ide/...`、`/api/ai/...` |

---

## 十二、会话收尾

```bash
# 停止调试
# 终止 pnpm start:debug:ide 进程（正常终止时 vite 退出钩子会关闭 Electron 并删除 ready-ide.json）

# 重置调试数据
rm -rf node_modules/.cache/yuna-debug-userdata-ide
```

---

## 附录 A · 关键 RPC 速查

| 用途 | 方法与路径 | action / body |
|---|---|---|
| 渠道列表 | `POST /api/ai/channels/list` | `{}` |
| 渠道日志 | `POST /api/ai/channels/logs` | `{"data":{"channelType":"qq","accountId":"bot-xxx"}}` |
| 保存渠道配置 | `POST /api/ai/channels/config` | `{"data":{...ChannelConfig}}` |
| 启动渠道 | `POST /api/ai/channels/connect` | `{"data":{"channelType":"qq","accountId":"bot-xxx"}}` |
| 停止渠道 | `POST /api/ai/channels/disconnect` | `{"data":{"channelType":"qq","accountId":"bot-xxx"}}` |
| Bot 状态 | `POST /api/ide/settings-actions/rpc` | `settings:botChannelStatus`，args `[{items:[{id,platform}]}]` |
| 同步 Bot 配置 | 同上 | `settings:syncBotChannels`，args `[{integrations:[...]}]` |
| 微信开始扫码 | 同上 | `settings:wechatBotStartScan`，args `[{integrationId}]` |
| 微信轮询状态 | 同上 | `settings:wechatBotPollStatus`，args `[{sessionKey}]` |
| 微信取消扫码 | 同上 | `settings:wechatBotCancelScan`，args `[{sessionKey}]` |
| 微信登出 | 同上 | `settings:wechatBotDisconnect`，args `[{botId}]` |
| 微信账号列表 | 同上 | `settings:wechatBotListAccounts`，args `[{}]` |

统一信封：`{"action":"<动作名>","args":[<按位入参>],"yunaWinId":"<窗口身份>"}`。
`yunaWinId` 可从 `eval "new URLSearchParams(location.search).get('yunaWinId')"` 读取；本流程的只读断言可留空。

---

## 附录 B · 驱动脚本子命令

`node scripts/cdp-driver.mjs <子命令> [参数] --port 9223`

| 子命令 | 用途 |
|---|---|
| `list` | 枚举窗口 target |
| `analyze` | 标题 / URL / 正文 / 可交互元素统计 |
| `snapshot` | 可访问性快照（可交互元素缩进树） |
| `screenshot [path]` | 截图保存 PNG |
| `click "<tag:text 文本>" \| "<CSS 选择器>"` | 点击（文本匹配 `innerText`/`title`/`aria-label`） |
| `dblclick "<选择器>"` | 双击 |
| `fill "<选择器>" "文本"` | 填表（兼容 React 受控组件与 contenteditable） |
| `eval "表达式"` | 执行任意 JS 并返回结果 |
| `key <键名>` | 键盘按键 |
| `type "文本"` | 输入文本 |
| `wait <ms>` | 等待 |
| `front` | 置前窗口 |

> `--port` / `--target` 须置于子命令**之后**。
> PowerShell 中选择器含双引号时用单引号包裹整个参数。
> 本应用为定制化桌面 UI，个别控件点击可能无效，此时用 `eval` 读取状态逻辑兜底。
