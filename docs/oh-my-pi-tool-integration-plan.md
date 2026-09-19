# oh-my-pi 工具接入方案：omp 成熟工具替换 yuan 手写工具

> 研究日期：2026-09-19
> 权威源码：`d:\code\oh-my-pi`（oh-my-pi v18.2.5 本地 clone，MIT 协议）
> 前置文档：[oh-my-pi-tool-port-feasibility.md](./oh-my-pi-tool-port-feasibility.md)（可行性研究 + 第八章捆绑 Bun 路径重估）、[oh-my-pi-edit-protocol-plan-v2.md](./oh-my-pi-edit-protocol-plan-v2.md)（**Tier 分档方案已废弃**，其第二章 omp 机制研究仍有效可引用）
> 结论先行：**采用「捆绑 Bun 常驻 worker + 工具级 JSONL RPC」形态，把 yuan 手写文件工具替换为 omp 原版工具实现（100% 原版行为），yuan 的 ToolRegistry / 审批门禁 / 流式 UI / IPC 层全部保留。模型分档保留——走 omp 原生机制：会话当前活跃模型名传给 worker，classifyModel/editDescription 按模型动态分档（hashline 适配差的模型族自动回落 replace），yuan 侧不写死任何模型族名单。性能硬性要求：达到 omp 原生性能（见 4.7）。**

***

## 一、方向定调（用户确认，最高优先级）

1. **目标是「替换」而非「移植思路」**：把 `src/main/utils/ai/tools` 下的手写文件工具替换为 omp 的成熟工具实现，接入原版完整能力（行号化读取、hashline 锚定编辑、native grep/glob、patch 微语言、工具级 prompt 描述等），不再做纯 TS 算法重写。
2. **模型分档保留，但只走 omp 原生机制**：用户所用模型各异，omp 按当前活跃模型自动分级（classifyModel/editDescription 动态切换、hashline→replace 自动回落）确实优秀，完整保留；yuan 侧不写死任何模型族名单——任意模型接入即获得与 omp 原版一致的分档行为。
3. 旧路线废弃说明：

   * 纯 TS hashline 移植（阶段一）已实测效果不理想并全部回退（`_shared/hashline` 已确认无残留）；

   * Tier 1/Tier 2 分档方案（edit-protocol-plan-v2.md 第三、四章）随「模型族分档不成立」一并废弃。

***

## 二、omp 侧关键事实（本轮源码逐点查证）

### 2.1 官方就支持「脱离 Agent 的工具级调用」

| 事实                                                                                                                         | 证据                                                                                |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 内置工具通过 `ToolFactory = (session: ToolSession) => Tool` 工厂构造，`BUILTIN_TOOLS` 覆盖 read/write/edit/grep/glob 等                  | `packages/coding-agent/src/tools/index.ts:L498-510`                               |
| 工具 execute 统一签名 `execute(toolCallId, params, signal?, onUpdate?, context?)`，onUpdate 支持流式 partial                          | `packages/coding-agent/src/tools/glob.ts:L143-149`、`grep.ts:L909-915`             |
| **官方存在最小 ToolSession mock 先例**：只提供 `cwd`、`settings`、`getSessionFile` 等字段，直接 `new ReadTool/EditTool/GrepTool...` 调用 execute | `packages/coding-agent/src/extensibility/legacy-pi-coding-agent-shim.ts:L227-267` |
| SDK 导出 `createAgentSession`、`SessionManager`、`createTools`、`BUILTIN_TOOLS`                                                 | `docs/sdk.md:L18-34`                                                              |
| 包 exports 暴露 `.`、`/*`、`./async/*`，子路径可直接 import 工具实现                                                                       | `packages/coding-agent/package.json:L82-108`                                      |
| 内部单工具执行路径：registry 按 toolName 取工具 → `tool.execute(...)` + 事件（`tool_execution_start/update/end`）                            | `packages/coding-agent/src/cursor.ts:L230-289`                                    |

### 2.2 五个核心工具的执行依赖矩阵

| 工具    | session 成员访问                                                                                                                            | Bun 专有                               | pi-natives                                               |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------- |
| read  | `settings`（images.autoResize、read.defaultLimit）、`getEditStore(session)` 记快照                                                             | 无                                    | `EditStore`（懒创建 `new EditStore()`，`edit/store.ts:L2-18`） |
| write | `enableLsp`、`settings`、`queueDeferredDiagnostics`（LSP writethrough，`write.ts:L644-659`）——worker 可 stub 关闭                               | `bun:sqlite`（checkpoint/附属，Bun 原生支持） | 类型/快照                                                    |
| edit  | `getEditStore(session)`（EditSession 双闸校验）                                                                                               | 无                                    | `EditSession`、editDescription                            |
| grep  | `cwd`、`settings`、`localProtocolOptions`、`skills`、`activeRules`、`getSessionFile()`、`sessionManager`（`grep.ts:L931-971`）——多为可 stub 的上下文读取 | 无                                    | `grep` 函数                                                |
| glob  | `cwd`、`settings`、`agentRegistry`、`skills`、`activeRules`（`glob.ts:L164-220`）                                                             | 无                                    | `natives.glob`（`glob.ts:L123-136`）                       |

**结论：最小 ToolSession = 真实** **`cwd`** **+** **`settings`** **+ 懒创建** **`editStore`，其余成员按官方 shim 形态给轻量 stub 即可；唯一硬运行时要求是 Bun（`bun:sqlite`** **+** **`import ... with { type: "text" }`** **加载 prompt markdown，均 Bun 1.4.2 原生支持）。**

### 2.3 分发形态

* `@oh-my-pi/pi-coding-agent` npm 包发布 **TS 源码**（`main: ./src/index.ts`），Bun 直接执行 TS，无需编译。

* `@oh-my-pi/pi-natives` 为 N-API cdylib（`pi_natives.<tag>.node`），发布为 **6 个平台 leaf 包** `@oh-my-pi/pi-natives-<tag>`，安装时分发（`docs/natives-build-release-debugging.md:L185-187`）；`win32-x64` 在支持列表（`native/loader-state.js:L35-42`）。

* 工具的模型侧描述（prompt）随包走：`read.ts:L39` `import readDescription from "../prompts/tools/read.md" with { type: "text" }`、`grep.ts:L27` 同款——**接什么工具就自动获得什么工具描述，无需 yuan 手写**。

* edit 工具 description 是**动态的**：`editDescription(model)` 按模型类（classifyModel）切换 compact/native 变体；hashline 跑不好的模型族在 omp 内部自动回落 replace 模式——**这就是「任意模型都可用」的官方答案**。

### 2.4 RPC 模式为什么不能用于工具级调用（排除理由）

omp 官方 RPC（JSONL stdin/stdout）命令仅 `prompt/steer/follow_up/abort/new_session/bash`（`docs/rpc.md:L110-176`）——只能触发**完整 Agent 轮次**；`set_host_tools`/`host_tool_call` 是反方向（宿主给 omp 的 Agent 提供工具），均不满足「调 omp 的内置工具」。故 worker 不用 omp RPC 模式，而是自研薄 JSONL 协议直接驱动工具层。

### 2.5 POC 实测结论（2026-09-19，全绿）

POC 目录 `build/omp-poc`（临时，实施期复用）：捆绑 Bun 1.4.2 + `bun add @oh-my-pi/pi-coding-agent@18.2.5`（590 包 106s；仅 onnxruntime-node/protobufjs 两个无关 postinstall 被拦截）。五工具全通：read 30ms、grep 17ms（native）、glob 9ms、write 16ms、edit 29ms。实测修正的关键契约：

| 事实 | 说明 |
|------|------|
| 最小 ToolSession 只需 5 字段 | `cwd` / `hasUI: false` / `getSessionFile: () => null` / `getSessionSpawns: () => null` / `settings: Settings.isolated()`（4.4 代码块按此为准） |
| edit 参数名为 `input` | 非 `patch`；patch 文本首行直接 `[PATH#TAG]`，**无** `*** Begin Patch` 包裹 |
| edit 成功返回新 header + diff | `{content:[{text:"[sample.ts#6D35]\n..."}], details:{diff, firstChangedLine, op}}`，tag 新鲜度链路 read→edit 自动续接 |
| Tool 对象 schema 是函数 getter | `parameters`/`description` 非 enumerable；工具描述经工具定义层获取（cursor.ts 执行桥同源） |
| 工具 result 统一形态 | `{content:[{type:"text",text}], details, isError?}`——代理工具 toModelOutput 直接取 content[].text |
| pi-natives win32-x64 自动安装加载 | 无需手工分发 leaf 包（npm optionalDependencies 机制生效） |

***

## 三、方案选型

| 方案                                  | 做法                             | 保真度  | 结论                                           |
| ----------------------------------- | ------------------------------ | ---- | -------------------------------------------- |
| A. 纯 TS 算法移植（旧路线）                   | 重写 hashline 协议                 | 协议级  | 已废弃（阶段一失败 + 方向纠正）                            |
| B. **常驻 Bun worker + 工具级 RPC（本方案）** | worker import omp 工具，主进程代理工具转发 | 100% | **推荐**                                       |
| C. omp RPC 整轮接入                     | omp 完整 Agent sidecar           | 100% | 粒度错位：是「能力并存」不是「工具替换」（feasibility 第八章形态 A），排除 |
| D. SDK createAgentSession 整会话嵌入     | worker 内跑 omp 会话               | 100% | 同样是整轮粒度，且引入 omp 会话/系统提示词体系，排除                |

***

## 四、目标架构

### 4.1 架构图

```
┌─ Electron 主进程 (Node) ────────────────────────────────────────┐
│  ToolRegistry                                                    │
│   ├─ 代理工具: read/write/edit/grep/glob（AnyAgentTool 形态）    │
│   │    ├─ 审批门禁: isApprovalGated + ToolPolicySnapshot（保留） │
│   │    └─ 流式: onUpdate → context 回调 → 渲染层 UI（保留）      │
│  OmpWorkerClient（JSONL RPC、超时、崩溃重启、会话路由）          │
└──────────────┬───────────────────────────────────────────────────┘
               │ stdio JSONL（最小 env，对齐 DshRuntimeConnection 模式）
┌─ 常驻 Bun worker（捆绑 Bun 1.4.2，复用 resolveDshBunRuntime）──┐
│  import @oh-my-pi/pi-coding-agent（BUILTIN_TOOLS / 工具类）      │
│   ├─ Map<sessionKey, ToolSession>（按会话隔离，cwd 首见构造）    │
│   ├─ EditStore（pi-natives，常驻内存，tag/seenLines 状态）       │
│   └─ 工具描述查询（editDescription 按活跃模型动态生成）          │
└──────────────────────────────────────────────────────────────────┘
```

### 4.2 worker 生命周期（对齐 DSH 既有模式）

* 启动：`resolveDshBunRuntime()` 解析捆绑 Bun（版本实测 + `.bun-version` 校验，失败 fail-loud 提示 `pnpm run download:binaries`，禁止回退）→ spawn `bun resources/omp/worker.ts`，env 最小化（仅 PATH + 必要变量），stdio JSONL 通道 + 握手帧（版本号/工具清单）。

* 常驻：全局单 worker 多会话复用（按 `sessionKey` 隔离 ToolSession，LRU 上限防泄漏）。

* 崩溃处理：exit 事件检测 → 自动重启 → 进行中的请求立即返回错误（fail-loud）；重启后 EditStore 状态丢失，首次 read 自动重建快照（omp 语义天然容忍）。

* 空闲退出：可配置空闲超时自杀，下次调用冷启动（首版可不做，常驻即可）。

### 4.3 RPC 协议草案（自研，≤5 种帧）

```ts
// 主进程 → worker
{ id, op: "init",    ompVersion, workspaceRoots }
{ id, op: "call",    sessionKey, cwd, model, tool, params }   // 单工具调用
{ id, op: "describe", model, tool }                             // 取动态描述
{ op: "dispose",     sessionKey }                               // 会话结束清理
// worker → 主进程
{ id, type: "ok",     result }
{ id, type: "update", partial }                                 // 流式 partial（grep 计数/edit diff 预览等）
{ id, type: "error",  code, message, recoverable }
{ type: "log", level, message }                                 // 诊断日志
```

* 序列化：JSONL（每行一帧）；result 中二进制（如图片读取）走 base64 或临时文件引用（POC 定）。

* 超时：默认 60s/请求，工具级可覆盖；abort 信号经 `{op:"cancel", id}` 透传 omp 的 `signal` 参数。

### 4.4 最小 ToolSession 构造（照官方 shim）

worker 内每个会话构造：

```ts
// 实测最小构造（照官方 legacy-pi-coding-agent-shim.ts:L226-234，POC 已验证）
const session = {
  cwd,                                       // 会话工作区（真实）
  hasUI: false,
  getSessionFile: () => null,
  getSessionSpawns: () => null,
  settings: Settings.isolated(),             // omp Settings（真实，worker 内解析）
  // editStore 不预置：getEditStore(session) 懒创建（edit/store.ts:L2-18）
};
const tools = { read: BUILTIN_TOOLS.read(session), write: BUILTIN_TOOLS.write(session), ... };
```

### 4.5 模型自适应（omp 原生按当前模型分级，保留）

- 主进程每次 `call`/`describe` 帧携带当前会话**活跃模型名**。
- worker 内 edit 工具经 `editDescription(model)` 自动产出该模型适配的描述变体；hashline 适配差的模型族由 omp 内部（classifyModel）自动回落 replace 模式。
- 分档能力**保留且完全由 omp 原生逻辑实现**：yuan 侧不存在任何模型族判断代码——用户换什么模型，分档行为都与 omp 原版一致。

### 4.6 审批与流式映射

* 审批：omp 工具自身不做审批（审批在其 Agent 循环层），worker 里的工具是纯执行体。yuan 侧代理工具保留完整审批字段：`read/glob/grep → readOnly: true`，`write/edit → dangerous + forceApproval`，走既有 `isApprovalGated`/`ToolPolicySnapshot` 链路，拒绝时**请求根本不进 worker**。

* 流式：omp `onUpdate(partial)` → RPC `update` 帧 → 代理工具的 context 流式回调 → 现有渲染层，UI 零改动。

*- 输出：omp 工具 result → 代理工具 `toModelOutput` 适配为 yuan 现有 outputSchema（模型看到的内容即 omp 原版输出：行号化读取、`[path#tag]` header、grep 分组结果等）。

### 4.7 性能要求（达到 omp 原生性能，用户硬性要求）

- 架构保证：常驻 worker（冷启动一次摊销）；grep/glob/edit 重活全部留在 pi-natives 原生层（与 omp 原生同内核）；结果经 JSONL 流式回传（update 增量帧，不全量重发）。
- 性能预算：单工具调用 RPC 附加开销 P95 ≤ 15ms（不含工具自身执行时间）；大结果（grep 万级命中、MB 级 read）额外开销 ≤ 10%。
- 基准方法：bench 脚本对比「同进程直调 omp 工具」vs「经 RPC worker 调用」，负载取真实场景（yuan 仓库 grep、5MB 文件 read、连续 20 次 edit 往返），各 20 轮取 P50/P95，纳入集成冒烟门禁。

### 4.8 实现偏差与实测记录（Phase 1 落地后回填）

- 协议（4.3 偏差）：`init` 帧取消，worker 启动即发 `ready`（ompVersion + 工具清单）；新增 `ping/pong` 存活探测帧与 `cancel` 中止帧；请求 id 由主进程自增，cancel 按 `targetId` 路由。
- 模型自适应（4.5 偏差）：call/describe 帧均带 `model`（请求上下文 modelId，缺省不传）；worker describe 已走 `toolWireSchema` 产出 wire schema；**edit 描述分档变体密度（多模型族 prompt 变体）延后 Phase 2**，Phase 1 describe 直接返回目录 dump 的通用描述。
- bundle 产物偏差：pi-coding-agent 含 Bun 专属 text 资源导入（模板/tool-views/CHANGELOG 等），`bun build` 产物**必然多文件**，脚本用 `--outdir dist` 而非 `--outfile`，extraResources 整目录拷贝 `build/omp/dist/ → omp/`；`omp-legacy-pi-modules` 为 omp 自打包虚拟模块（仅 legacy pi 插件懒加载触发），显式 `--external`。
- 依赖安装：staging 用 `bun install`（bun add 无参不读 package.json）；bun 平铺布局下 pi-ai 等传递依赖根级可见；natives 两包全量重拷至 `dist/node_modules`。
- 产物规模实测：入口 omp-worker.js ≈ 34.8MB + 5 个资源文件；握手自检（spawn → ready → ping/ok）随打包脚本执行。
- 集成冒烟实测（真实 Bun，`YUAN_OMP_SMOKE=1`）：7 用例全绿；RPC 往返 P50=0.20ms / P95=0.31ms（预算 ≤15ms，omp 原生级）；中文 + 反斜杠路径往返无损；hashline edit 生效；大结果按 omp 原生 150KB 字节预算截断且 `details.truncation` 元数据透传（omp 原版语义，非 RPC 丢失）；shutdown 后自动重启。附带修复：OmpWorkerClient `handleExit` 旧进程残留 exit 事件污染新进程状态（绑定 source 引用判定）。
- CDP 实测（IDE 会话，env `YUAN_AI_TOOLS_MODE=omp`，真实模型 deepseek-v4-flash）：omp 五件套以原名进入 IDE 工具集，模型真实调用 glob（列出工作区文件）、read（读回内容，中文无损）、write（审批卡渲染 → 允许 → 落盘）；omp 原版错误格式（`Path not found`）正确透传；bun worker 进程随首次工具调用拉起。附带修复：ideOmpTools `emitApproval` 空实现导致审批卡不渲染、轮次永久挂起（注入 `pushIdeChatEvent` 完整闭包）。
- Electron 打包验证：omp 产物（omp-worker.js ≈34.8MB + 5 资源 + node_modules natives）随 extraResources 进入 win-unpacked/resources/omp/，捆绑 Bun 运行产物 worker 握手自检通过（omp 18.2.5 ready + ping/pong），productionEntry（resourcesPath/omp）链路对应。**踩坑修正**：electron-builder extraResources 默认排除 node_modules 目录名，natives 改经 `build/omp/vendor/` 承载并以 `to: omp/node_modules/` 映射（bundle 脚本自检前临时映射 dist/node_modules）。
- 遗留（与 omp 无关的环境问题，待白天处理）：① before-pack DSH 闭包检查对 DSH 0.1.2-rc.1 新增 required peers 误报（已修：peer 可实际解析即满足）；② 本地 node_modules 曾因 install 中断半残（已修：frozen --force 重链）；③ NSIS makensis 编译失败（ERR_ELECTRON_BUILDER_CANNOT_EXECUTE，electron-builder 26 未透传 makensis stderr，输入文件齐全、makensis 可执行，下次打包用 debug 抓详情）；④ 主窗口 debug 会话渲染层 React 不挂载（root 空，IDE 会话正常，与 omp 主进程改动无关）。
- **深度审计（vs 原版 v18.2.5，1:1 对等复核）**：执行层分档天然 1:1（worker 直接调原版工具对象 + per-session activeModel + EditTool `#policy()` 每次动态求值）；catalog 与原版 fresh dump 哈希一致（CATALOG MATCH）；worker execute 四参签名（toolCallId/params/signal/onUpdate）正确。框架限制导致的已知偏差（标注不修）：omp `onUpdate` 流式 partial 增量帧在 IDE 渲染层降级为仅进度提示（不影响最终内容）；image content 块丢弃（ToolModelOutput 仅 text/json）；omp `details` 元数据（truncation 等）不透出模型上下文（仅 UI 层可用）。
- **本轮修补（审计缺口 + 搬运 omp 原生逻辑）**：① edit 描述分档动态刷新接线（4.5 偏差条目作废）：omp 原生 describe 机制搬运——ompProxyTools 新增 `refreshOmpProxyDescriptions`（8s 超时 fail-open，仅刷 edit 单工具），aiRuntime 组装点与 IDE buildIdeToolSet 均 await 刷新，deepseek 等族 describe 即产 replace 变体；② worker describe 竞态修复：全局 describe 会话改 per-model 分桶（LRU 8），并发 describe 帧互不污染，桶内工具实例跨帧缓存；③ abort 语义对齐：中止以 `CANCELLED` RPC 错误上抛（不转模型可见 isError 结果）；④ 分档模型名解析：渲染层 modelId 为条目 id（如 `custom-gw6iush3`），omp classifyModel 仅识别裸请求名（如 `deepseek-v4-flash`）——新增 `resolveOmpTierModelName`（条目 id 精确命中或缺省默认条目时经 resolveIdeModelRuntimeConfig 换裸名，解析失败回退原值）；⑤ 执行态分档挂点：IDE 路径无全局 requestContext，omp call 帧的 model 恒缺省致 `#policy()` 退回 hashline——ideOmpTools execute 就地 `runWithRequestContext({modelId})` 注入；⑥ 白名单绕过封堵（P0）：edit hashline 形态路径嵌在 input 首行 `[path#hash]` 快照头、原白名单只查 `params.path` 完全绕过（CDP 实测工作区外文件被成功编辑）——`extractPathCandidate` 统一提取 input 快照头路径；`file://` URI 被内部资源放行规则误放（CDP 实测可读工作区外任意文件）——file:// 归一为本地路径参与白名单（attachment://local:// 仍放行），传 worker 的 params 保持原样维持 omp 原生行为；⑦ 审批卡路径补全：hashline 形态 relPath 由 input 快照头提取，审批卡不再显示空路径。
- **CDP 实测（复测轮，deepseek-v4-flash 默认模型）**：修复前模型被迫用 hashline input 形态（describe 恒 full 密度）且以绝对路径+file:// 双通道绕过白名单编辑工作区外文件；修复后同模型同任务——模型用 omp 原名 `read`/`edit`，edit 走 **replace 参数形态**（`path/old_string/new_string`）一次成功（文件实测 v2.0.0），审批卡携带 `path=version-test.txt`；`file://` 工作区外路径被拦截（`error: path is outside the workspace`）。分档端到端闭环 = describe 分档（模型看到 replace schema）+ 执行分档（`#policy()` 按 replace 解析）双向一致。
- **性能评分（RPC 附加开销，真实 Bun worker）**：ping P50=0.19ms / P95=0.32ms（历史基线 0.20/0.31，无回归）；describe（edit 分档动态求值后）P50=0.27ms / P95=0.39ms；分档描述长度 default(hashline full)=5235 字符 vs deepseek(replace)=1134 字符（replace 变体 token 开销 -78%，长上下文场景系统性收益）。预算 P95 ≤ 15ms，实际裕量 38 倍；**综合评分：性能 A（omp 原生级附加开销）、对等性 A（1:1 复核 + 3 项框架限制偏差已标注）、安全性 A-（两个 P0 白名单绕过已封堵并实测）**。
- **打包依赖可达性验证**：生产等价布局实测 ALL PASS——按 electron-builder 实际映射构造安装目录（`binaries/` 平铺 + `omp/omp-worker.js` + `omp/node_modules/natives`），捆绑 Bun 完整链路 ready→ping→grep（pi-natives 原生内核加载实锤）。静态核对：主进程侧零 `@oh-my-pi/*` 运行时依赖（全内联 dist-electron）；worker 侧 pi-coding-agent/pi-ai 内联；`omp-legacy-pi-modules` 动态 import 仅在 legacy pi 插件 + `isCompiledBinary()||PI_BUNDLED` 触发（worker env 白名单不含 PI_BUNDLED、JS 产物非 compile 二进制）→ 永不触发。**硬编码修复**：bundle-omp.mjs `NATIVE_PACKAGES` 原硬编码 `win32-x64`，改为运行时探测 staging 实际安装的 `pi-natives-*` 平台包（pi-natives optionalDependencies 声明 linux/darwin/win32 × x64/arm64 六平台，bun install 按平台自动装），`--external` 与 vendor 拷贝同源动态派生，跨平台打包不再需要改代码；平台包缺失仍 fail-loud。
- **"即用即教育"机制审计与 CDP 验证（结论：无需搬运，auto-repair 缺位可接受）**：omp 教育机制五件——①输出即教材（read/grep 带 `[path#TAG]` 锚头与 edit hashline 输入同构）②描述即教材（hashline-compact.md 按模型分档）③结果即教育（edit 回显新锚点内容）④错误即教育（语法破坏 → Warning "re-read and fix" + LLM auto-repair 兜底）⑤循环破解（repeat-read 提示 + 原生 no-op 拦截）——①②③⑤随 worker 直调原版工具天然 1:1 生效；④的 auto-repair 因 shim session 无 modelRegistry 优雅跳过（设计如此，无崩溃风险）。CDP 实测闭环：故意指令破坏 `syntax-test.js` 语法 → edit 返回**完整 Warning 教育文本**（语法破坏检测为 pi-natives 本地能力，正常工作）→ 模型准确理解指引 → 自主调用 `lsp_diagnostics` 定位 TS1109 → `edit` 修复 → 复检 `No diagnostics` → 汇报完成。**yuan 链路实际优于 omp auto-repair**：教育文本 + yuan 自有 LSP 诊断工具的组合是"精确报错 + 主模型修复"，而 omp auto-repair 是 smol 小模型盲修（~12% 候选为纯回退需拒收）；LLM 修复桥接列为 Phase 2 观察项，非必需。
- **CRITICAL 守卫 + 溢出落盘落地（CDP 实测通过）**：① `commandCriticalGuard.ts`——21 条破坏性模式（rm -rf 根路径/--no-preserve-root/fork 炸弹/dd 写盘/远程脚本执行/关机等）整条+分段双重匹配，复用 `maskShellQuotedText` 引号掩码防误伤（`grep "shutdown the queue"` 放行）；语义取"提权审批"而非硬拒绝（命中把权限规则 pass 降级 ask，用户审批卡兜底）。CDP 实测：`echo bypass-check-ok` 无卡直跑；`echo rm -rf /` 命中弹卡 → 批准后无害执行。② `commandOutputSpill.ts`——完整输出同步追加 `.yuna/shell-output/cmd-*.log`，超 100KB 保留并在结果尾部附提示（read/grep 可达），未超即删零残留 + 7 天/50 个清理。CDP 实测：274890B 输出 → 日志保留 → 模型按提示用 grep 命中 `LINE-0:` 早期行。踩坑：jest 下 WriteStream 异步 open 与 rmSync 句柄时序竞态（ENOENT），改 `appendFileSync` 同步写规避；另发现框架层已有 Large-tool-result 持久化（.yuna/tool-results/，100k chars 阈值），与 spill 互补（框架存最终 result 文本、spill 存全量原始输出），提示均可见。③ auto-background 维持 Phase 2（分析见汇报）。
- **子任务全工具链 CDP 实测（omp 五件套 × TaskCreate 派发）**：静态链路确认——TaskCreate 派发的子代理工具集走同一 `buildIdeToolSet`（omp 替换对其同样生效），仅 explore 型按只读白名单二次收敛，且任务族/交互门工具嵌套剥离不触及 omp 五件。CDP 实测（真实模型 deepseek-v4-flash）：主线程 TaskCreate（taskId=ta-10，非 explore）→ 子代理依次 write（审批卡 `write_file` → 批准 → 28 字节落盘）/ read（两行内容读回）/ glob（`*.txt` 命中 4 文件）/ grep（`SUBAGENT` 第 1 行命中）/ edit（审批卡 `edit_file` → 批准 → `edit me`→`edited by subagent` 一次成功）/ read（复检确认）——6 步全绿零重试；主线程 wait_agent 收到完整报告后独立 read 复核，磁盘内容与子代理报告一致。结论：子代理与主线程同能力面（含审批门 write_file/edit_file 存量 gate key 与「来自子任务」审批事件透传），omp 五件套在子任务链路 1:1 生效。
- **项目自有 skills × idea 引擎 CDP 实测（Agent 技能调用链）**：`workspace:openPath` 切主项目到 `d:\code\me\yuan-platform` → `workspace:listDiskSkills` 扫到 50 个项目自有 skills（idea 家族 34 个全命中，`.yuna/skills` + `.claude/.cursor/.opencode` 兼容目录，`.trae/skills` 不在兼容名单但同 slug 由 .claude 覆盖）；用户消息 `/idea` 前缀 → `matchSkillPrefix` 命中注入 SKILL.md（`#### Skill: idea` 系统块 + skill 目录纳入本轮可读根）→ Agent 真实执行 `idea status`（exit 0：活跃变更 refactor-edge-agent-shared-base [build 15/23 tasks]，next /idea-build）与 `idea doctor`（exit 0：项目级 skills 118 文件完整 ×4 平台、8 脚本可执行、CodeGraph 初始化；警告项如实透出——openspec CLI 未装、.pulse.yaml 15 个未知字段为项目既有现象）。只读约束全程遵守，零文件写入。注意：PowerShell 测试脚本经函数包装传参时 `$args` 自动变量会污染数组载荷（单元素数组被展平），RPC 测试须内联构造。

***

## 五、工具替换清单与分阶段

### Phase 1（核心五件套）

| yuan 现有手写工具                           | 替换为 omp 工具 | 说明                                |
| ------------------------------------- | ---------- | --------------------------------- |
| `basics/readFile.ts`                  | `read`     | 行号化输出 + 快照记录 + 分段/摘要能力            |
| `basics/writeFile.ts`                 | `write`    | stripWriteContent / 短读覆盖拒绝 / 写后快照 |
| `openclaw/edit/tool.ts`（openclawEdit） | `edit`     | 5 种编辑模式 + 双闸校验 + patch 微语言        |
| `basics/searchInFilesRg.ts`           | `grep`     | native grep（原 ripgrep 内核替代）       |
| `openclaw/glob/tool.ts`               | `glob`     | native glob                       |
| `openclaw/grep/tool.ts`               | `grep`     | 同上（两处搜索工具统一收敛）                    |

* 工具对模型暴露**采用 omp 原名**（read/write/edit/grep/glob）+ omp 原版描述（随包 markdown），保证模型获得与 omp 官方一致的工具契约。

* **IDE 侧接入（Phase 1 补充范围，用户确认）**：IDE agent 自建工具集（`ideChatService.buildIdeToolSet`，独立于 ToolRegistry）同步替换——omp 模式下移除自建 `read_file/write_file/edit_file/glob/grep` 五件，注入 omp 原名五件套（`ideOmpTools.ts` 包装：白名单校验 + 审批门复用 write_file/edit_file gate key + 写前快照 + 触碰徽标 + `emitApproval` 推送审批卡）。`list_dir`/`view_image`/LSP/终端等 IDE 专属工具保留。

* **保留不动**：`appendFile`、`listDirectory`、`deletePath`、`copyPath`、`movePath`、`createDirectories`、`checkPathExists`、`executeCommand*`、`httpRequest`、`askUserQuestion` 及 openclaw/web/ffmpeg/wallpaper/repository 等全部业务工具。

### Phase 2（可选扩展，验证后另立变更）

* `executeCommand` → omp `bash`（PTY/后台/输出解析更强）；新增 `ast-grep`/`ast-edit`（Rust AST 能力）、LSP 诊断联动。

### 实施顺序（TDD）

1. **POC 验证清单**（第一个任务，fail-loud）：Bun 1.4.2 加载 `@oh-my-pi/pi-natives` win32-x64 leaf 包；import BUILTIN\_TOOLS + shim ToolSession 跑通 read/edit；`bun:sqlite` 可用；`import with {type:"text"}` 可用。任一失败即停下重评。
2. worker 脚本 + RPC 协议（协议层 jest 全覆盖）。
3. 主进程 OmpWorkerClient + 生命周期管理（jest）。
4. 代理工具 ×5 注册 + 审批/流式映射（jest，mock client）。
5. 集成冒烟脚本（真实 Bun + 真实 omp 包跑五工具用例矩阵）。
6. 灰度开关接入 + CDP 实测。

***

## 六、灰度与回退

* 新增配置 `aiTools.mode: "legacy" | "omp"`（默认 `legacy`，agent 级可覆盖；设置页 Phase 1 可先隐藏，仅配置文件生效）。

* **legacy 实现不删除**：手写工具与代理工具并存注册，`mode` 决定 registry 暴露哪套——回退 = 改一行配置，无代码回滚。

* omp 模式下任一工具调用失败且错误码为 `recoverable`（worker 崩溃/协议异常）时，按配置自动降级为 legacy 工具执行一次并告警（可关闭）。

## 七、供应链与打包

* npm 依赖：`@oh-my-pi/pi-coding-agent` 与 `@oh-my-pi/pi-natives` 锁定具体版本（拒绝 floating，omp 日更节奏下不锁等于不可测试）；升级走「改版本 → 冒烟套件全绿 → 记录」流程。

* 打包：构建脚本（对齐 `bundle-openclaw.mjs` 先例）显式拷贝 `worker.ts` + `node_modules/@oh-my-pi/**` + 当前平台 leaf 包 → `resources/omp/`（禁用 electron-builder extraResources 递增拷贝，防残留——项目既有教训）。

* 体积：POC 后评估 omp 依赖树体积；超出预期时裁剪 leaf 包与依赖树。

## 八、TDD 测试点（jest 强制）

| 层               | 用例                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| RPC 协议          | 帧编解码、半包/粘包、超时、cancel、错误码、大结果分块                                                                                  |
| OmpWorkerClient | 握手、崩溃重启、进行中请求快速失败、sessionKey 路由、LRU 淘汰                                                                          |
| 代理工具            | 参数映射（yuan 参数 → omp 参数）、readOnly/dangerous 字段、审批拒绝不进 worker、流式 onUpdate 透传、toModelOutput 形态                      |
| 协议 mock worker | Node 侧模拟 worker 全协议分支（jest 不依赖真实 Bun） |
| 性能基准 | RPC 附加开销 P50/P95 断言（对齐 4.7 预算）；大结果分块传输吞吐 |                                                                          |
| 集成冒烟（脚本）        | 真实 Bun + omp：read 行号输出与 header、read→edit tag 校验拒绝/通过、write 覆盖短读拒绝、grep 命中、glob 结果、中文/空格/反斜杠 Windows 路径、CRLF、大文件 |

## 九、CDP 验证步骤（按 docs/agent-debug.md SOP）

1. `pnpm start:debug:ide`（CDP 9223，ready-ide.json）→ `node scripts/cdp-driver.mjs` 驱动。
2. 配置切换 `aiTools.mode: "omp"` → 发起 agent 会话 → 断言模型实际调用 read（返回含行号 + `[path#tag]` header）→ edit（锚点编辑成功；伪造 tag 被拒并提示重读）→ grep/glob。
3. 审批链路：write/edit 触发审批弹窗 → 拒绝路径不进 worker → 允许路径正常执行。
4. 流式：grep 过程 update 帧在渲染层可见。
5. 崩溃恢复：杀 worker 进程 → 下次调用自动重启成功。
6. 验证后切回 `legacy` 确认清场（注意测试种入的假 key/账户回滚——既有教训）。

## 十、风险与对策

| 风险                            | 等级 | 对策                                       |
| ----------------------------- | -- | ---------------------------------------- |
| ToolSession/工具 API 随 omp 日更漂移 | 高  | 版本锁定 + 冒烟套件门禁升级；shim 只依赖官方 mock 形态（最稳定面） |
| pi-natives win32-x64 加载失败     | 高  | POC 第一项 fail-loud；leaf 包随构建脚本显式分发        |
| worker 常驻内存增长（EditStore/快照）   | 中  | 会话 dispose 清理 + LRU 上限                   |
| asar/打包路径问题                   | 中  | resources/omp 显式拷贝 + 打包后冒烟               |
| omp 工具输出与 yuan 现有 UI 契约差异     | 中  | 代理层 toModelOutput 适配；渲染层按 omp 输出形态渐进适配   |
| bun:sqlite 首次加载性能/冷启动延迟       | 低  | 常驻 worker 摊薄；握手帧带回工具清单供预热                |

## 十一、待用户确认的决策点

| # | 决策点             | 选项                                                               |
| - | --------------- | ---------------------------------------------------------------- |
| 1 | 替换范围            | A. 仅上表 Phase 1 六处（推荐）/ B. 同步替换 OpenClaw runtime 内同功能工具           |
| 2 | 工具命名            | A. omp 原名 read/write/edit/grep/glob（推荐，契约最完整）/ B. 保留 yuan 旧名仅换实现 |
| 3 | 灰度粒度            | A. 全局配置项（推荐）/ B. per-agent                                       |
| 4 | 崩溃降级            | A. 自动降级 legacy + 告警（推荐）/ B. 仅报错                                  |
| 5 | Phase 2 是否预埋开关位 | A. 只做 Phase 1 / B. 预留 ast/bash 扩展位                               |

