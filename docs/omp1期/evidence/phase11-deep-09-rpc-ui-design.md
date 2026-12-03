# 第十一期第二轮深挖 D09：RPC / 工具渲染 / 版本治理设计

> 状态：**只读分析 + 可实施设计，未修改业务代码，未运行 pnpm / build / test**。
> 上游：`D:\code\oh-my-pi` @ `2c974c4c29`（19.4.1），基线 `0ba99d7b35`（19.2.1）。
> 下游：`D:\code\me\yuan-platform`（Electron 主进程 + React/TS 渲染层）。
> 前置证据：`phase11-02-tools-edit.md`、`phase11-09-peripheral-sdk.md`、`phase11-10-tui-delivery.md`。
> 本文件只负责「落点 + 接口草案 + TDD/UI 验收 + 风险」，不产出实现代码。

---

## 1. 背景

上游 19.2.1 → 19.4.1 期间，与「异步 job id / 工具结果详情 / 浏览器中继 / 版本常量 / SDK wire」相关的五组变化，需要在下游给出可落地设计：

| 编号 | 级别 | 主题 | 上游提交 | 下游现状 |
|---|---|---|---|---|
| P0-11 | P0 | 异步 job id `bg_N` → 两词 slug | `1122fba3af` | worker 侧 id 被当作不透明串透传，但 catalog 描述/测试夹具仍硬编码 `bg_N` |
| E-1 | P1 | edit 预览 `notice` / `checkoutNotice` | `4fa2df9495`、`9d5fcdebb3`、`399e38f224` | `ideNativeTools` 只提取 diff；渲染层无 notice 语义 |
| B-3 | P1 | bash 详情 `access` / `changes` | `ce654b815a` | 下游完全无 `access`/`changes` 消费 |
| BR-1 | P1 | browser relay `pastSessions` / `resume` | `7a6e28a5bd` | 下游为 v2 分叉，无 RPC 会话模型 |
| V-1 | P1 | 版本常量单一来源 | 交付重构 | 6+ 处硬编码 `19.2.1/19.2.0` |
| RPC-1 | P2 | SDK wire 增量 | `cee0ace9bb` 等 | 下游无 `sdk/rust`，无消费方 |

设计原则：**只吸收行为与边界契约；渲染数据链路沿用下游既有的「主进程编码 → 文本围栏 → 渲染层解析分段」范式，不新造并行事件通道。**

---

## 2. P0-11 异步 job id：`bg_N` → slug

### 2.1 上游真实行为（`src/async/job-id.ts` + `job-manager.ts`）

- 生成器：
  - `deriveBashJobSlug(command)`：从命令行解析首个简单命令，产出 1–2 个 kebab token（`cargo-build`、`bun-test`、`sleep`），多级包装（`env/timeout/sudo/bash -c`）会被 unwrap。
  - `deriveTextSlug(text)` / `deriveEvalJobSlug(title, language)`（`eval-py`/`eval-js`）。
  - `sanitizeJobSlug(slug)`：归一为 URL-safe、widget-safe 的 1–2 token。
- 领取：`#claimJobId` → `preferredId`（显式传入优先）否则 `sanitizeJobSlug ?? deriveJobSlug`；若冲突追加 `-2`、`-3`……；会话级 `usedAutoIds` 保证 auto slug 不复用。
- 形态不变量（关键）：slug 仅含 `[a-z0-9-]`，**绝不含下划线**；旧 `bg_N` 含下划线。下游自有 manager 的 id 为 `job_<base36>_<n>`（含下划线）。三者天然不冲突。

### 2.2 下游落点与现状

| 关注点 | 下游文件 | 现状 |
|---|---|---|
| worker 帧 id | `src/main/utils/ai/tools/ide/protocol.ts:189` `IdeAsyncResultJob.id`；`workerAsyncJobRegistry.ts:95-120` | 直接以 `frame.job.id.trim()` 为 Map 键，已按不透明处理（✅ 无需改语义） |
| proc:// 解析 | `ideProcUrlCore.ts:187-214` `parseProcTarget`（`id = url.rawHost \|\| url.hostname`） | kebab slug 可作为 hostname；但错误文案示例与校验未显式声明 slug |
| 展示 | `ideAsyncJobs.ts:316` `[${job.id}] ...`；`ideProcUrlCore.ts:374/432` `proc://${job.id}` | 原样输出，slug 可直接展示（✅） |
| 终止 | `ideProcUrlCore.ts:683-702` → `provider.killJob(id, ownerId)` | 按 id 查表，slug/legacy 均可（✅） |
| 旧记录 | `asyncJobJournalCore.ts` / `workerAsyncJobRegistry.ts:168-214` `restoreWorkerAsyncJobs` | journal 只存 `id` 字符串，无形状解析（✅）；但无「混合 id」回归用例 |
| 自有 manager | `asyncJobManagerCore.ts:395` `job_${startTime...}_${counter}` | 与上游 slug 分属两套 id 空间，保持现状即可 |
| catalog 描述 | `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json:110` | bash 描述仍写 `bg_N`（❌ 需重生成） |
| 测试夹具 | `workerAsyncJobRegistry.test.ts`、`ideProcUrlCore.test.ts`、`ideAsyncJobs*.test.ts` 大量 `bg_N`/`bg_1` | 需改 slug 并保留 legacy 用例 |

> 结论：**运行时链路本身已经是 id 不透明**，P0-11 的下游工作量集中在「catalog 重生成 + 解析/展示/终止的显式兼容 + 旧记录混合回归」。

### 2.3 接口/类型草案（无 any）

```ts
/** 异步 job id 来源分类：用于展示/兼容分支判断，禁止用于改写 id 本身 */
export type AsyncJobIdOrigin = 'worker-slug' | 'worker-legacy' | 'local';

/** 单个异步 job id 的分类结果 */
export interface AsyncJobIdClass {
  /** 原始 id（保持原样，作为所有查表/终止的键） */
  id: string;
  /** 来源分类 */
  origin: AsyncJobIdOrigin;
}

/** 上游 slug 形态：1–2 个 kebab token */
const SLUG_JOB_ID = /^[a-z0-9][a-z0-9-]*$/;

/** 旧 worker 形态：bg_<digits> */
const LEGACY_WORKER_JOB_ID = /^bg_\d+$/;

/** 下游自有 manager 形态：job_<base36>_<n> */
const LOCAL_JOB_ID = /^job_[a-z0-9]+_\d+$/;

/**
 * 判定一个异步 job id 是否可用于 proc:// 寻址。
 * 拒绝空串、含 `/`、`.`,`..`，避免路径穿越与 URL 形态错误。
 * @param rawId 原始 id
 */
export function isValidAsyncJobId(rawId: string): boolean {
  const id = rawId.trim();
  if (id === '' || id === '.' || id === '..' || id.includes('/')) return false;
  return SLUG_JOB_ID.test(id) || LEGACY_WORKER_JOB_ID.test(id) || LOCAL_JOB_ID.test(id);
}

/**
 * 分类异步 job id（仅用于展示/兼容，不影响按 id 查表）。
 * @param rawId 原始 id
 */
export function classifyAsyncJobId(rawId: string): AsyncJobIdClass {
  const id = rawId.trim();
  if (LEGACY_WORKER_JOB_ID.test(id)) return { id, origin: 'worker-legacy' };
  if (LOCAL_JOB_ID.test(id)) return { id, origin: 'local' };
  return { id, origin: 'worker-slug' };
}
```

> 说明：`isValidAsyncJobId` 的宽进（slug ∪ legacy ∪ local）保证「新 slug、旧 `bg_N`、下游 `job_`」三态并存时不误拒；分类只影响文案（例如旧记录可追加「历史任务」轻标记），**不得**把 `bg_N` 改写成 slug，否则 journal/terminate 的键会漂移。

### 2.4 TDD / UI 验收

- Jest（`src/main/utils/aiRuntime/ide/chat/__tests__/`）：
  1. `parseProcTarget` 接受 `proc://cargo-build`、`proc://eval-py-2`、`proc://bg_7`、`proc://job_main`，列出/单读/`/streams`/`/kill` 均命中。
  2. `workerAsyncJobRegistry` 录制 `cargo-build` 帧与 `bg_1` 帧并存，`listWorkerAsyncJobSnapshots` 同时返回，`hasWorkerAsyncJob` 双真。
  3. `restoreWorkerAsyncJobs` 混合 journal（`bg_*` 旧记录 + slug 新记录）恢复后不串行、不覆盖、不丢。
  4. catalog 断言：`ide-tool-catalog.json` 的 bash 描述不含 `bg_N`（改为幂等的「run in background as a named job」表述）。
- UI（明暗双主题）：异步任务面板同时出现历史 `bg_` 与新 slug 条目时无空白/重复；点击终止后条目状态收敛；`proc://<slug>` 列表行排版不溢出。
- 回归：`ideProcUrlCore.test.ts` 现有 `bg_1` 用例全部保留（验证旧兼容），新增 slug 用例。

### 2.5 风险

1. **proc:// 命名空间碰撞**：worker slug 可能与常驻服务名/agent id 同名（如命令 `npm run dev-server`），`ideProcUrlCore.ts:404-409` 会抛「歧义」。保持现状（显式歧义报错）即可，但需在文档/提示中说明；**不建议**给 worker id 加强制前缀改写。
2. **URL host 归一化**：`parseProcTarget` 依赖 `url.hostname`，纯数字 slug 或大写输入可能被 URL 层改写。设计上 `derive*` 已产小写字母开头；补充 `isValidAsyncJobId` 前置校验可兜底。
3. **测试夹具迁移面宽**：`workerAsyncJobRegistry.test.ts`、`ideProcUrlCore.test.ts`、`ideAsyncJobs*.test.ts` 内 `bg_*` 均需保留一部分作为 legacy 用例，避免「全改 slug 后旧记录路径失去覆盖」。

---

## 3. P1 工具渲染：edit `notice`/`checkoutNotice` + bash `access`/`changes`

### 3.1 上游数据形状

- edit：
  - `PerFileDiffPreview.notice?: string`（`tools/details/edit.ts:29`）：远程 `ssh://` 目标延迟预览占位，**非错误**，渲染应淡化且不计失败。
  - `EditToolPerFileResult.checkoutNotice?: string`（`edit.ts:40`）、`EditToolDetails.checkoutNotice?: string`（`edit.ts:83`）：跨 worktree 编辑提示。
  - `checkoutNotice` 会被 `edit/index.ts:811-819` 拼进 `result.content` 的 `notes`（`notes.join("\n\n")`），因此**模型可见文本里已含该提示**。
- bash：
  - `BashToolDetails.access?: "read" | "write" | "execute"`（`tools/details/bash.ts:54`）。
  - `BashToolDetails.changes?: ToolCommandRenderDispatch[]`（`bash.ts:60`）。
  - `ToolCommandRenderDispatch { tool: string; mode: "help" | "execute"; exitCode: number; args?: Record<string, unknown>; tier?: ToolTier; readOnlyHint?: true; inner?: unknown }`（`tools/details/tool-commands.ts`）。`changes` 中 `edit` 派遣携带真实 diff，`write` 派遣携带写入内容。

### 3.2 下游数据链路（现状）

```
worker(edit/bash) 
  → IdeToolWorkerClient.call 返回 { content, details, isError }
  → ideToolProxies.executeIdeToolProxy 直接返回完整 output
  → ideNativeTools.buildIdeNativeTool.execute
        text = ideToolResultToText(result)（content 文本）
        edit 成功：appendEditResultDiff(text, result) 追加 ```yuna-edit-diff 围栏
        bash：仅做副作用失效，不消费 details.access/changes
  → 聊天事件（文本）→ 渲染层
  → agentChatSegments.parseAgentChatSegments
        extractEditResultDiff 解析 ```yuna-edit-diff → file_edit 分段
```

关键事实：**details 不直接投递渲染层**（唯一例外是 debug 的专用事件 `ide_debug_result`）。因此 notice/access/changes 必须由主进程编码进文本围栏，再由渲染层解析，才能与现有 `yuna-edit-diff` 链路保持一致。

### 3.3 落点与渲染规则

**主进程**
1. `ideNativeTools.ts`（edit 成功分支，`appendEditResultDiff` 附近，~1523）：
   - 从 `details.checkoutNotice` 与 `details.perFileResults[].checkoutNotice` 提取；追加新围栏 ` ```yuna-edit-notice\n<json>\n``` `。
   - **去重**：`checkoutNotice` 已随 content 文本进入 `text`，围栏只为「结构化渲染」服务；渲染层展示 notice 时若正文已含同文，则不重复追加正文（用路径+文本做键）。
2. `ideNativeTools.ts`（bash 成功分支，~1548-1562）：
   - 读 `details.access` 与 `details.changes`；把每条 `ToolCommandRenderDispatch.inner` 归一为 `BashChangePreview`（`edit`→diff、`write`→content）。
   - 追加 ` ```yuna-bash-changes\n<json>\n``` `（设置字符上限，超出截断并标记）。
3. `ideToolResultDetails.ts`（纯纹理路径兜底）：`buildBashSuffix` 可补 `access` 徽标文字（如 `[bash: write]`），但结构化展示仍以围栏为准。

**渲染层 `agentChatSegments.ts`**
1. 新增围栏常量与解析：`EDIT_NOTICE_FENCE_LANG='yuna-edit-notice'`、`BASH_CHANGES_FENCE_LANG='yuna-bash-changes'`。
2. `FileEditSegment`（~197-205 附近）扩展可选字段：`notice?`、`previewNotice?`、`origin?: 'edit' | 'bash-change'`、`access?: 'read' | 'write' | 'execute'`。
3. `yuna-edit-notice` → 附着到同路径 `file_edit` 分段的 `notice`；无对应分段时生成仅带 notice 的轻卡片。
4. `yuna-bash-changes` → 为每条 change 生成 `file_edit` 分段（`origin='bash-change'`，复用 edit diff/write 卡片），并把 `access` 作为徽标附着。
5. 去重：与 legacy 从工具入参推断的 `file_edit`（`~1777-1837`）按 `isNew + path + diff` 键去重，避免「bash 改了文件」出现两张卡。

**渲染风格（yuna 主题）**
- notice/checkoutNotice：`var(--void-fg-3)` 淡化文本 + 小图标，**不使用错误红**，不影响 `renderClass` 的 `file_edit` 归类。
- access 徽标：`read` 中性、`write` 警示色、`execute` 强调色，均取 `--void-*` 令牌，禁止硬编码。
- 卡片沿用既有 file_edit/write 卡片，不新造外观。

### 3.4 预览 `notice` 的边界

`PerFileDiffPreview.notice` 属于**编辑执行前的流式预览**（远程延迟预览），上游在 `onPreview` 通道产出。下游流式预览 `buildStreamingFileEditSegment` 依据的是**工具入参 partial JSON**，不消费 worker preview 详情帧。故：
- 默认 **N/A**（不实现），远程文件最终结果仍携带真实 diff，不影响最终展示。
- 若未来接入 worker preview 事件，再映射为 `previewNotice`，届时按「淡化 + 非错误」渲染。

### 3.5 接口/类型草案（无 any）

```ts
/** edit 结果 cross-worktree 提示围栏载荷 */
export interface EditNoticeFencePayload {
  /** 顶层 checkoutNotice（单文件/聚合） */
  notice?: string;
  /** 逐文件 checkoutNotice */
  perFile?: Array<{ path: string; notice: string }>;
}

/** bash 单条文件变更的渲染预览 */
export interface BashChangePreview {
  /** 派遣工具：edit 展示 diff，write 展示内容 */
  tool: 'edit' | 'write';
  /** 变更文件路径 */
  path: string;
  /** unified diff（tool='edit'） */
  diff?: string;
  /** 写入内容（tool='write'） */
  content?: string;
  /** 是否新建文件（write 卡片语义） */
  isNew?: boolean;
  /** 该次派遣的退出码 */
  exitCode?: number;
}

/** bash access/changes 围栏载荷 */
export interface BashChangesFencePayload {
  /** 本次运行触达文件系统的最强动作 */
  access?: 'read' | 'write' | 'execute';
  /** 文件变更预览（已按大小上限截断） */
  changes: BashChangePreview[];
}
```

> 归一 `inner` 时必须走 `unknown` + 类型守卫（`isRecord`/`readString`/`readNumber`），**禁止 any**；`inner` 缺失或形状不符时跳过该条，不抛错。

### 3.6 TDD / UI 验收

- Jest：
  1. `extractEditNotice(details)`：顶层/逐文件两种形态、缺省不发生成、重复文本去重。
  2. `extractBashChanges(details)`：edit dispatch→diff、write dispatch→content、非对象 inner 跳过、超大 diff 截断标记。
  3. `agentChatSegments`：`yuna-edit-notice` 附着同路径卡片、不产生 error 样式；`yuna-bash-changes` 生成 `origin='bash-change'` 分段且与 legacy 分段去重。
- UI（明暗双主题，实机）：
  - 跨 worktree edit：卡片下方出现淡化提示，**不显示为失败**。
  - bash 改文件：出现文件变更卡片（可折叠 diff/内容）+ access 徽标；无空白、无重复卡片、无标题粘连。
  - 行为回归：原有 `yuna-edit-diff` 卡片与「真实 diff 优先」逻辑不变。

### 3.7 风险

1. **文本围栏有损**：围栏是文本编码，超大数据会膨胀上下文；必须设每段/总字符上限并截断标记，且围栏只进「展示用回执」，不应污染模型语义（`appendEditResultDiff` 现状已是此模式，沿用但控制体积）。
2. **checkoutNotice 双显**：上游已把提示并入正文；若不与围栏去重会显示两遍。以「路径 + 归一文本」为键去重。
3. **access/changes 覆盖有限**：仅内嵌 shell 观测到 filesystem 操作时才有；`pty`/user-shell 路径可能缺省。渲染层必须对空 changes 降级（不建卡片），不能假定存在。
4. **与 magic/edit 双路径一致性**：`magic` 模式结果形状不同，需在 `ideNativeTools` 分支判断，避免对 magic 结果误提 notice/changes。

---

## 4. P1 browser relay：`pastSessions` / `resume`

### 4.1 上游真实行为（`packages/browser-relay` + `relay/protocol.ts`）

- 协议（新增，向后兼容）：
  - `PanelCall` 增 `{ op: "pastSessions"; cwds: string[] }`。
  - `PanelPastSession { path: string; id: string; cwd: string; title: string | null; prompt: string; modified: number }`。
  - `ToNativeHost.open` 增可选 `resume?: string`（`--resume <sessionFile>`）。
  - `RpcSessionInfo` 增可选 `sessionId?: string`。
  - `OVERLAY_PROTOCOL_VERSION` / `PANEL_PROTOCOL_VERSION` 保持 1。
- 会话逻辑（`extension/worker/rpc-sessions.ts`）：
  - `open({cwd,title,tabIds,resume?})`；新会话从其他运行中会话**剥除**其 `tabIds`（一个 tab 只属一个会话）。
  - 新会话发 `get_state`（私有 id `omp-worker:identify`）解析 `data.sessionId` 回填，使运行中会话可匹配磁盘会话文件。
- 面板（`panel/app.tsx`/`header.tsx`）：`pastSessions` 转发、会话切换器「Previous chats」、`freshTab` 双动作（New chat here / Open chat）。

### 4.2 下游现状与关键差异

- 下游 `src/main/utils/aiRuntime/ide/browser/v2/protocol.ts` 为**独立分叉（v2）**：
  - `PanelCall = collabHosts | collabLink | installs`，无 `pastSessions`。
  - `ToNativeHostMessage.open = { t:'open'; cwd; extensionId }`，无 `resume`。
  - `RpcSessionInfo` 在 messages 层不存在（v2 面板不走 `omp --mode rpc` 会话）。
- 下游 relay **服务端**通过 `browserRelayServer.ts` 动态 `import('@oh-my-pi/pi-coding-agent/tools/browser/relay/server')` 的 `startRelayServer` 启动 → 升级引擎后上游 relay 的 `pastSessions` 处理**随包自带**。
- 但**扩展与面板**是下游自有分叉（`resources/browser-relay/extension/**`，纯 JS）：
  - `worker/panel-handlers.js` 仅处理 `relayStatus/tabs/activeTab/capture/teach/models/reload`，**没有 RPC 会话模型**。
  - 面板 `panel/session*.js` 直接对接 Yuna 聊天，不存在「启动 `omp --mode rpc` 会话文件」的概念。

### 4.3 产品取舍（推荐 A）

- **方案 A（推荐，暂不移植）**：下游浏览器面板不是上游的「omp RPC 会话」模型，而是 Yuna 自有聊天通道。若产品需要「历史会话切换」，应基于 **Yuna thread store** 实现（列出本工作区历史 thread → 点击切回），复用 `useStreamingChat`/`threadTypes`，而不是移植上游 `pastSessions/resume`（后者依赖 omp 会话文件与 `--resume` 生命周期）。收益：与现有产品语义一致、无协议分叉维护成本。代价：不复用上游面板实现。
- **方案 B（条件移植，仅当产品确认要 omp 会话模型）**：
  1. `protocol.ts` 增 `PanelPastSession`、`PanelCall.pastSessions`、`ToNativeHostMessage.open.resume?`、会话信息 `sessionId?`（全部可选，v2 版本号不变）。
  2. `resources/browser-relay/extension/worker/panel-handlers.js` 增 `pastSessions` 分支转发 relay；新增会话 open/resume 与 tab 剥除逻辑。
  3. 面板增「Previous chats」切换器（沿用 yuna 主题/明暗）。
  4. 前提：引擎已升级到 19.4.1，relay `startRelayServer` 已支持 `pastSessions`，native host 已支持 `resume`。

### 4.4 接口草案（方案 B 时）

```ts
/** 一个磁盘上的历史浏览器会话（与 relay 的 pastSessions 结果同形） */
export interface PanelPastSession {
  /** 会话文件路径（resume 传参） */
  path: string;
  /** 会话 id（运行中会话回填同值） */
  id: string;
  /** 会话启动目录 */
  cwd: string;
  /** 会话标题（从未命名时为 null） */
  title: string | null;
  /** 首条 prompt（含 tab 上下文块；无则空串） */
  prompt: string;
  /** 最后写入时间（epoch ms） */
  modified: number;
}

/** 面板转发的历史会话请求 */
export type PanelCall =
  | { op: 'collabHosts' }
  | { op: 'collabLink'; instanceId: string }
  | { op: 'installs' }
  | { op: 'pastSessions'; cwds: string[] };

/** 原生消息主机 open：新增可选 resume */
export type ToNativeHostMessage =
  | { t: 'open'; cwd: string; extensionId: string; resume?: string }
  | { t: 'link'; extensionId: string }
  | { t: 'rpc'; line: string }
  | { t: 'relay'; line: string };
```

### 4.5 验收 / 风险

- 若走 A：无协议改动，仅需在计划中登记「不移植」并在产品需求出现时基于 thread store 设计。
- 若走 B：明暗双主题下切换器无空白/重复；旧会话 `resume` 可续；tab 归属不跨会话；协议为可选字段，旧扩展不识别 `pastSessions` 时 relay 返回错误而非崩溃。
- 风险：下游 relay 服务端随引擎自带 `pastSessions`，但若扩展仍为旧分叉，**功能可发现但无法使用**（面板无入口）；两端口版本须同批升级，否则出现半可用状态。

---

## 5. P1 版本常量单一来源治理

### 5.1 现状盘点（硬编码点）

| 位置 | 常量/字面量 | 用途 |
|---|---|---|
| `build/ide-tool-poc/package.json:6` | `@oh-my-pi/pi-coding-agent: 19.2.1` | **引擎 pin（应作唯一真源）** |
| `build/ide/package.json` | `@oh-my-pi/pi-coding-agent: 19.2.1` | staging 安装清单（由 bundle 对账） |
| `scripts/bundle-ide-tool.mjs:175` | 读 poc manifest `engineVersion` | 已动态（✅） |
| `scripts/bundle-ide-tool.mjs:65` | `NATIVES_ARM64_FALLBACK_VERSION='19.2.0'` | win32-arm64 leaf 回退 |
| `scripts/natives-matrix.mjs:26/28` | `ARM64_FALLBACK_VERSION='19.2.0'` / `ARM64_FALLBACK_JS_VERSION='19.2.1'` | 矩阵回退校验 |
| `scripts/lib/worker-staging-core.ts:5/11` | `DEFAULT_TARGET_VERSION='19.2.1'` / `DEFAULT_FALLBACK_VERSION='18.20.2'` | worker staging 验证默认 |
| `scripts/verify-worker-staging.ts:89` | 帮助文案 `19.2.1` | CLI 提示 |
| `src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:45` | `REPAIR_HINT` 写死 `19.2.1` | native 加载失败提示 |
| `src/main/utils/ai/tools/ide/engineVersion.ts` | 读 `engine-version.json` / dev manifest | 已动态（✅） |
| 测试 | `scripts/__tests__/natives-matrix.test.ts`、`worker-staging-core.test.ts`、`fWorkerRelay.regression.test.ts`、`e2e-browser/fixtures/browserRelayV2.ts` | 断言字面量 |

### 5.2 方案：以 poc manifest 为唯一真源

1. 新增共享模块 `scripts/lib/engine-version.mjs`：
   - `readCanonicalEngineVersion(): { version: string; source: string }`：读 `build/ide-tool-poc/package.json` 的 `dependencies["@oh-my-pi/pi-coding-agent"]`，校验 `x.y.z`，缺失即 fail-loud。
   - `resolveArm64Fallback(canonical: string): NativesFallback | null`：默认返回 `null`（目标版本同版 leaf 即可用）；仅当显式配置 `build/ide-tool-poc/package.json#nativesArm64Fallback` 或环境变量 `YUNA_NATIVES_ARM64_FALLBACK` 时返回 `{ leafVersion, jsVersion }`。
2. 改造消费方：
   - `bundle-ide-tool.mjs`：`installArm64NativesFallback` 从 `resolveArm64Fallback` 取；缺失回退则 fail-loud 并提示「目标版本无 arm64 leaf」，而不是静默用旧版本。
   - `natives-matrix.mjs`：回退常量改为从共享模块派生（或删除常量，改由 CLI `--fallback` 注入）；保留「JS/leaf 版本一致」校验。
   - `worker-staging-core.ts`：`DEFAULT_TARGET_VERSION` 改为调用共享模块（模块内 `try/catch` 兜底：文件缺失时回退一个保守默认，避免单测/CLI 导入即崩）；`DEFAULT_FALLBACK_VERSION` 保留「更老稳定版」语义并注明用途。
   - `verify-worker-staging.ts`：帮助文案动态拼接 canonical。
   - `piNativesVcs.ts`：`REPAIR_HINT` 不再写死，运行时用 `readBundledEngineVersion()`（已有）+ 缺省文案。
3. 测试改造：所有断言从共享模块读值，不再写 `'19.2.1'`；新增一致性用例（canonical == staging == matrix expected）。

### 5.3 接口草案（无 any）

```ts
/** 引擎版本真源 */
export interface EngineVersionSource {
  /** x.y.z */
  version: string;
  /** 来源标识（相对路径） */
  source: string;
}

/** arm64 回退配置（仅显式配置时存在） */
export interface NativesArm64Fallback {
  /** leaf 包版本（如 19.2.0） */
  leafVersion: string;
  /** JS 包版本（如 19.2.1） */
  jsVersion: string;
}

/** 读取 canonical 引擎版本；缺失/非法 fail-loud */
export function readCanonicalEngineVersion(): EngineVersionSource;

/**
 * 解析 arm64 回退；未配置返回 null（表示目标版本应自带同版 leaf）。
 * @param canonical 当前 canonical 引擎版本
 */
export function resolveArm64Fallback(canonical: string): NativesArm64Fallback | null;
```

### 5.4 TDD / 验收

- Jest：
  1. `engine-version` 读取 fixture manifest → 返回正确 version/source；缺失/非法 → 抛错。
  2. 一致性：`readCanonicalEngineVersion().version === natives-matrix 的 expectedVersion === worker-staging 的 targetVersion`。
  3. arm64：未配置回退 → `null`；配置回退 → 矩阵给出 warn 且允许。
- 命令（仅登记，本轮不运行）：`pnpm run natives:matrix -- --check`；`pnpm run verify:worker-staging -- --version <canonical>`；`pnpm run bundle:ide-tool`（升级后）。
- 验收：`git grep -n "19\.2\.1" src scripts` 仅剩历史/注释/迁移文档，无运行时常量。

### 5.5 风险

1. **双清单漂移**：`build/ide-tool-poc/package.json` 与 `build/ide/package.json` 两处 pin，bundle 会对账但仍可能不同步；建议升版流程先改 poc，再由 bundle 覆盖 build/ide。
2. **arm64 leaf 缺失**：19.4.1 若未发布 win32-arm64 leaf，回退到 19.2.0 会被新版版本哨兵拒绝（等于不可用）。必须 fail-loud，不能静默回退。
3. **脚本导入副作用**：`engine-version.mjs` 若在模块顶层读文件，单测/打包环境可能路径不同；用「函数内读取 + 兜底默认」而非顶层求值。
4. **piNativesVcs 运行期版本**：`REPAIR_HINT` 改为动态后，若 `readBundledEngineVersion` 返回空串，需保留可读的通用提示，避免出现空版本号。

---

## 6. P2 RPC 增量登记（`sdk/rust` wire）

### 6.1 上游新增

| 字段/命令 | 形状 | 语义 |
|---|---|---|
| `clear_context` | `ClearContextCommand` → `ClearContextResult { droppedCount }` | 新命令，旧端不识别会报未知命令 |
| `aiu` / `aiuMissing` | `Usage.aiu`、`Usage.aiuMissing`；`SessionAiu { nano, unknownCalls }`；`SessionStats.aiu` | AI 用量计量 |
| `noop` | `ToolResultMessage.noop` | 空操作结果标记 |
| `exited` | `BashResult.exited` | 命令进程退出信息 |
| `signOutError` | `LogoutResult.signOutError` | 登出失败原因 |
| `LogoutAccountConnection` | `LogoutAccount.connection` + `LogoutAccountConnection` / `LogoutAccountLink` | 账号连接/链接信息 |

### 6.2 下游结论

- 下游**无 `sdk/rust`、无上游 wire 消费方**；`aiRuntime` 内 `noop/exited` 仅为本地语义（`ToolExecRuntime` 进程退出、`browserRelayDaemonModule.exited`），与 wire 无关。
- **决策：本轮不新增 wire 类型，仅登记。** 若未来下游接入上游 `pi-wire`/SDK JSON：
  - 读取端必须**容忍未知字段**（不要 `exact` 校验、不要穷尽联合强校验）；
  - `clear_context` 作为**新命令**需在命令分发表显式登记，否则按「未知命令」处理更安全；
  - 语义映射：`aiu`→token/用量统计；`exited`→服务/任务终态；`signOutError`→provider 鉴权错误展示；`noop`→工具空结果不渲染卡片。

### 6.3 接口草案（仅当未来接入）

```ts
/** 未来接入时的可选增量（读取端全部可选，保持向后兼容） */
export interface Usage {
  /** AI 用量（nano 单位） */
  aiu?: number;
  /** 缺失的用量计数 */
  aiuMissing?: number;
}

/** 登出结果错误 */
export interface LogoutResult {
  /** 登出失败原因 */
  signOutError?: string;
}

/** 清除上下文命令结果 */
export interface ClearContextResult {
  /** 丢弃的消息数 */
  droppedCount: number;
}
```

### 6.4 验收 / 风险

- 验收：文档登记 + 现有 `aiRuntime` 行为零改动（无回归）。
- 风险：若将来「部分接入」而又做穷尽序列化/反序列化，旧端会因新增字段失败；务必以可选字段 + 未知字段容忍为默认。

---

## 7. 接口汇总（可直接落地）

```ts
// ---- job id ----
export type AsyncJobIdOrigin = 'worker-slug' | 'worker-legacy' | 'local';
export interface AsyncJobIdClass { id: string; origin: AsyncJobIdOrigin }
export function isValidAsyncJobId(rawId: string): boolean;
export function classifyAsyncJobId(rawId: string): AsyncJobIdClass;

// ---- edit notice ----
export interface EditNoticeFencePayload {
  notice?: string;
  perFile?: Array<{ path: string; notice: string }>;
}

// ---- bash changes ----
export interface BashChangePreview {
  tool: 'edit' | 'write';
  path: string;
  diff?: string;
  content?: string;
  isNew?: boolean;
  exitCode?: number;
}
export interface BashChangesFencePayload {
  access?: 'read' | 'write' | 'execute';
  changes: BashChangePreview[];
}

// ---- renderer segment 扩展（示意） ----
export interface FileEditSegmentNoticeFields {
  notice?: string;
  previewNotice?: string;
  origin?: 'edit' | 'bash-change';
  access?: 'read' | 'write' | 'execute';
}

// ---- browser relay（方案 B） ----
export interface PanelPastSession {
  path: string; id: string; cwd: string;
  title: string | null; prompt: string; modified: number;
}

// ---- version governance ----
export interface EngineVersionSource { version: string; source: string }
export interface NativesArm64Fallback { leafVersion: string; jsVersion: string }
export function readCanonicalEngineVersion(): EngineVersionSource;
export function resolveArm64Fallback(canonical: string): NativesArm64Fallback | null;
```

围栏常量（主进程与渲染层同一字符串，集中定义避免拼写漂移）：

```ts
export const EDIT_RESULT_DIFF_FENCE_LANG = 'yuna-edit-diff';   // 既有
export const EDIT_RESULT_NOTICE_FENCE_LANG = 'yuna-edit-notice'; // 新增
export const BASH_CHANGES_FENCE_LANG = 'yuna-bash-changes';      // 新增
```

---

## 8. 验收清单

### 8.1 TDD（Jest，强制）

1. job slug：`parseProcTarget` 兼容 slug/legacy/local；registry 混合录制；journal 混合恢复；catalog 无 `bg_N`。
2. edit notice：顶层/逐文件 checkoutNotice 提取与去重；围栏解析附着分段；not-error 渲染。
3. bash changes：edit/write dispatch 归一；非对象 inner 跳过；超限截断；legacy 去重。
4. 版本：canonical 一致性、arm64 回退显式/缺省分支。
5. RPC 增量：无（仅文档），确保 `aiRuntime` 不回归。

### 8.2 UI（明暗双主题实机）

- 异步任务面板：slug + legacy 混合列表无空白/重复；终止收敛。
- edit 卡片：跨 worktree notice 淡化显示，非错误；真实 diff 仍展示。
- bash 卡片：文件变更卡 + access 徽标；无重复卡、无标题/文字粘连。
- 浏览器面板（若走方案 B）：切换器无空白/重复，历史会话可续。

### 8.3 命令（本轮不运行，交付时执行）

- `pnpm run typecheck`（改动文件）、`pnpm run lint`（改动文件）。
- `pnpm run natives:matrix -- --check`、`pnpm run verify:worker-staging`。
- `jest` 指定 `workerAsyncJobRegistry.test.ts`、`ideProcUrlCore.test.ts`、`agentChatSegments` 相关测试。

---

## 9. 风险与依赖

1. **引擎升级前置**：P0-11 的 slug、edit notice、bash changes、relay pastSessions 均以 worker/relay 升到 19.4.1 为前提；未升版时上述字段不存在，需按「缺省降级」设计（不得报错）。
2. **文本围栏膨胀**：bash changes/diff 可能很大，必须限长并截断标记；围栏只服务展示，不应进入模型语义主通道。
3. **proc:// 命名空间**：slug 与服务/agent 同名会触发歧义错误；保持显式报错，不静默择优。
4. **arm64 可用性**：19.4.1 arm64 leaf 发布情况未验证（本轮无网络）；版本治理必须 fail-loud，禁止静默回退旧 leaf 导致版本哨兵硬失败。
5. **browser relay 分叉维护**：方案 B 会把下游 v2 面板与上游 RPC 会话模型耦合，长期维护成本高；除非产品明确需要 omp 会话切换，否则优先生成方案 A（基于 Yuna thread store）。
6. **双路径一致性**：edit 有 native（`ideNativeTools`）与 magic 两条路径，notice/changes 提取需按分支隔离，避免对 magic 结果误处理。
