# 【加急】omp debug（DAP）工具接入 IDE 方案

> 评估日期：2026-10-16
> 目的：评估将 omp 引擎的 `debug`（DAP 调试器）工具接入 IDE Agent 工具链的可行路径、连接点与落地步骤
> 结论：**DAP 实现已在 vendored 引擎与已构建 worker 产物内，接入属"纯接线"，无需移植**

---

## 一、结论速览

| 项 | 结论 |
| --- | --- |
| 是否需搬运/移植 DAP 代码 | ❌ 不需要。`dap/*`、`tools/debug.ts` 已随 vendored 引擎存在，且已编译进 `ide-tool-worker.js` |
| 接入方式 | ✅ 属"复制 + 连接"中的**连接**环节，甚至无需复制 |
| 唯一硬门 | `IDE_TOOL_NAMES` 白名单未含 `'debug'`（`isIdeToolName('debug')` 恒 false → `UNKNOWN_TOOL`） |
| 唯一逻辑改动 | 审批粒度由「工具级」细化为「action 级」 |
| 主要工作量 | 白名单 + 目录 dump 重生成 + 审批分级 + 提示词/UI 收尾 + 重打包 |

---

## 二、架构背景（为什么"连接"成立）

IDE 的 omp 工具**不跑在 Electron 主进程**，而是跑在一个**捆绑 Bun 常驻 worker** 内，主进程经 JSONL RPC 调用：

```
Electron 主进程 (Node)
  └─ IdeToolWorkerClient ──(JSONL RPC: call / describe / dispose / cancel / ping)──▶ bun.exe
                                                                                      └─ ide-tool-worker.js
                                                                                           └─ BUILTIN_TOOLS[tool](session)
```

| 角色 | 位置 |
| --- | --- |
| worker 入口 | `src/main/utils/ai/tools/ide/worker/ideToolWorker.ts` |
| worker 客户端 | `src/main/utils/ai/tools/ide/IdeToolWorkerClient.ts` |
| RPC 协议 | `src/main/utils/ai/tools/ide/protocol.ts` |
| 工具代理 | `src/main/utils/ai/tools/ide/proxy/ideToolProxies.ts` |
| 工具目录 | `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json` |
| 引擎运行时 | `resources/binaries/<platform>/bun.exe`（解析见 `src/main/utils/aiRuntime/runtimes/dsh/bunRuntime.ts`） |
| worker 打包 | `scripts/bundle-ide-tool.mjs`（`bun build --target=bun`） |
| vendored 引擎 | `build/ide/node_modules/@oh-my-pi/pi-coding-agent` |

**关键点**：omp 引擎的 Bun 专属实现（`Bun.spawn` / `Bun.listen` / `bun:sqlite` / `import ... with { type: "text" }` 等）在此架构下**不是障碍**——worker 本就运行在捆绑 Bun 下，无需向 Node 移植。

---

## 三、证据：DAP 已"在场"

1. **vendored 引擎含完整 DAP 源码**
   - `build/ide/node_modules/@oh-my-pi/pi-coding-agent/src/dap/{client,session,config,types,index}.ts`
   - `.../src/dap/defaults.json`、`.../src/tools/debug.ts`、`.../src/debug/*`、`.../src/prompts/tools/debug.md`

2. **引擎工具表含 `debug` 工厂**
   - `src/tools/index.ts` → `debug: DebugTool.createIf`
   - `src/tools/builtin-names.ts` → `"debug"` 列入内置工具名

3. **已构建产物已含 DAP**（`build/ide/dist/ide-tool-worker.js`，约 34.8 MB）
   - `DapSessionManager` ×36、`dapSessionManager` ×36
   - `debugpy` ×23、`gdb` ×10、`lldb-dap` ×5
   - `No active debug session` ×3

4. **worker 派发通用**
   - `getTool()` = `BUILTIN_TOOLS[name] ?? HIDDEN_TOOLS[name]`
   - 调用门 = `isIdeToolName(frame.tool)`；白名单放行即可执行

---

## 四、连接清单

| # | 连接点 | 文件 | 改动 |
| --- | --- | --- | --- |
| ① **白名单（唯一硬门）** | `src/main/utils/ai/tools/ide/protocol.ts` | `IDE_TOOL_NAMES` 增补 `'debug'` |
| ② **工具目录** | `build/ide-tool-poc/dump-tools.ts` | `names` 数组增补 `'debug'`，重跑 dump，产物拷贝回 `proxy/ide-tool-catalog.json` |
| ③ **主进程代理** | `src/main/utils/ai/tools/ide/proxy/ideToolProxies.ts` | 由 `IDE_TOOL_NAMES.map(...)` 自动生成，白名单后自动产出 `debug` 代理；仅需处理审批分级 |
| ④ **审批分级** | 同上（`isMutating` 判定） | 见第五节 |
| ⑤ **提示词** | `src/main/utils/aiRuntime/ide/prompts/idePromptSyncCore.ts`、`src/main/utils/aiRuntime/ide/chat/idePromptAssemblerCore.ts` | 增补 `tool.ideDebug` 条目 + 能力门控 |
| ⑥ **UI 呈现** | `src/renderer/packages/ide/src/features/yuna/components/panel/*` | 初版复用通用工具卡；专用 DebugCard 可后置 |
| ⑦ **重打包** | `scripts/bundle-ide-tool.mjs` | 无需复制任何源码，重打包即带上 DAP |

---

## 五、审批分级（唯一逻辑改动）

现状：`ideToolProxies.ts` 按**工具名**判定审批：

```ts
const isMutating = tool === 'write' || tool === 'edit' || tool === 'bash';
// readOnly: !isMutating
```

`debug` 的审批语义是**按 action**——引擎 `DebugTool.approval` 定义为：

```ts
DEBUG_READONLY_ACTIONS.has(action) ? 'read' : 'exec'
```

| 分级 | action | 门决策 |
| --- | --- | --- |
| 只读（免审批） | `output` `threads` `stack_trace` `scopes` `variables` `disassemble` `read_memory` `loaded_sources` `modules` `sessions` | pass |
| 执行（需审批） | `launch` `attach` `continue` `step_over` `step_in` `step_out` `pause` `evaluate` `write_memory` `custom_request` `terminate` 及全部断点写操作 | ask |

> "全部断点写操作" = `set_breakpoint` / `remove_breakpoint` / `set_instruction_breakpoint` / `remove_instruction_breakpoint` / `data_breakpoint_info` / `set_data_breakpoint` / `remove_data_breakpoint`。

**实现方向**：在代理侧为 `debug` 增加 action 感知的 gate 判定（读 `params.action`），只读放行、执行类走 `ToolApprovalCard`；其余工具保持现有 tool 级逻辑不变。

---

## 六、待实测验证点

| # | 验证点 | 说明 |
| --- | --- | --- |
| 1 | 工厂可实例化 | worker 会话用 `Settings.isolated()`，`DebugTool.createIf` 依赖 `settings.get('debug.enabled')`（默认 true），需确认返回非 null |
| 2 | cwd 传递 | `debug` 依赖 `session.cwd`，worker 会话已注入 `cwd`，需确认 launch/attach 解析正常 |
| 3 | catalog dump 可生成 | `describe` 帧走 `toolWireSchema(tool)` 转 JSON Schema，与 dump 脚本同路径，需确认 `debug` 条目可正常产出 |
| 4 | 传输模式覆盖 | 优先验证 stdio 模式（gdb / lldb-dap / debugpy 走管道）；socket/tcp 模式（dlv、js-debug）依赖适配器安装，另行验证 |
| 5 | 单会话约束 | 引擎限制「同时仅一个活跃会话」，需确认与 IDE 现有工具并发调度不冲突 |

---

## 七、落地步骤（建议顺序）

1. **白名单**：`protocol.ts` 的 `IDE_TOOL_NAMES` 增补 `'debug'`
2. **目录**：`build/ide-tool-poc/dump-tools.ts` 的 `names` 增补 `'debug'`，执行
   ```sh
   bun build/ide-tool-poc/dump-tools.ts
   ```
   将 `build/ide-tool-poc/generated/ide-tool-catalog.json` 覆盖到 `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`
3. **审批分级**：`ideToolProxies.ts` 增加 `debug` 的 action 感知 gate
4. **提示词**：注册 `tool.ideDebug` 并纳入能力门控
5. **UI**：初版复用通用工具卡，确认输出可读后再评估专用卡
6. **重打包**：`node scripts/bundle-ide-tool.mjs`
7. **冒烟**：按第六节逐项验证（建议先只读 action，再执行类 action）

---

## 八、风险与边界

- **审批面**：`evaluate`（任意表达式/REPL 命令）、`write_memory`、`custom_request`、`terminate` 具备副作用，必须落在审批门之后，禁止默认放行。
- **外部依赖**：DAP 适配器为外部二进制（gdb / lldb-dap / debugpy / dlv 等，共 14 个内置适配器），未安装时引擎返回带安装指引的错误文案；不属本方案阻塞项。
- **进程边界**：worker 内会产生适配器子进程与反向 `runInTerminal` 子进程，需纳入 worker 生命周期与崩溃自愈既有机制。
- **并发**：`debug` 在引擎侧为 `exclusive` 并发，需与 IDE 工具并发调度对齐。
- **版本漂移**：接入点依赖 vendored 引擎版本（`build/ide-tool-poc/package.json` 声明的引擎版本）；升级引擎时需复核 `dap/*` 与工具契约。

---

## 九、非目标

- 不改造 omp 引擎的 DAP 实现（`dap/*`、`tools/debug.ts`）。
- 不向 Node/Electron 主进程移植 DAP 传输层（worker 已在 Bun 下运行）。
- 首版不追求专用调试 UX（断点 gutter、调用栈面板、调试工具栏），以"agent 可调用 + 结果可读"为验收目标。

---

## 十、参考

- 引擎工具目录 dump：`build/ide-tool-poc/dump-tools.ts`
- 引擎 vendored 契约声明：`src/main/utils/ai/tools/ide/ideToolVendor.d.ts`
- worker 打包脚本：`scripts/bundle-ide-tool.mjs`
- 现有工具接入先例：`read` / `write` / `edit` / `grep` / `glob` / `ast_grep` / `bash` / `think`

---

## 附录 A：工具 1:1 逐层验证矩阵

> 验证日期：2026-10-16
> 层级定义：
> ① 引擎工具表 —— vendored `src/tools/index.ts` 的 `BUILTIN_TOOLS` / `HIDDEN_TOOLS`
> ② worker 白名单 —— `src/main/utils/ai/tools/ide/protocol.ts` 的 `IDE_TOOL_NAMES`
> ③ dump 名单 —— `build/ide-tool-poc/dump-tools.ts` 的 `names` 数组
> ④ 运行目录 —— `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`
> ⑤ 代理暴露 —— `ideToolProxies` 按 ② 生成

图例：`✓` 存在 ／ `✗` 不存在

| 工具 | ① 引擎 | ② 白名单 | ③ dump 名单 | ④ 运行目录 | ⑤ 代理暴露 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `read` | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入 |
| `write` | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入（审批门） |
| `edit` | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入（审批门） |
| `grep` | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入 |
| `glob` | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入 |
| `ast_grep` | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入 |
| `bash` | ✓ | ✓ | ✓ | ✓ | ✓ | 已接入（审批门） |
| `think` | ✓（隐藏） | ✓ | ✓ | ✓ | ✓ | 已接入 |
| `debug` | ✓ | ✗ | ✗ | ✗ | ✗ | **本次接入目标（全层缺席）** |
| `ast_edit` | ✓ | ✗ | ✓ | ✓ | ✗ | 目录已 dump，未暴露 |
| `checkpoint` | ✓ | ✗ | ✓ | ✓ | ✗ | 目录已 dump，未暴露 |
| `rewind` | ✓ | ✗ | ✓ | ✓ | ✗ | 目录已 dump，未暴露 |
| `hub` | ✓ | ✗ | ✓ | ✗ | ✗ | dump 阶段失败 |
| `github` | ✓ | ✗ | ✓ | ✗ | ✗ | dump 阶段失败 |
| `security_scan` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `ask` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `eval` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `lsp` | ✓ | ✗ | ✗ | ✗ | ✗ | IDE 走自研 `lsp` / `lsp_diagnostics` |
| `context_notes` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `new_context` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `task` | ✓ | ✗ | ✗ | ✗ | ✗ | IDE 走 `TaskCreate` 体系 |
| `todo` | ✓ | ✗ | ✗ | ✗ | ✗ | IDE 走 `TodoWrite` 体系 |
| `web_search` | ✓ | ✗ | ✗ | ✗ | ✗ | IDE 走自研 `web_search`（MCP 内置） |
| `memory_edit` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `retain` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `recall` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `reflect` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `learn` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `manage_skill` | ✓ | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `yield` | ✓（隐藏） | ✗ | ✗ | ✗ | ✗ | 未接入 |
| `goal` | ✓（隐藏） | ✗ | ✗ | ✗ | ✗ | 未接入 |

**小结**：已暴露 8 个；目录冗余 3 个（`ast_edit` / `checkpoint` / `rewind`）；dump 失败 2 个（`hub` / `github`）；未接入 18 个（含本次目标 `debug`）。

### 发现的 1:1 一致性偏差

| # | 偏差 | 证据 | 影响与建议 |
| --- | --- | --- | --- |
| D1 | 白名单 ↔ 代理暴露 | `ideToolProxies.test.ts` 断言模型可见工具集与 `IDE_TOOL_NAMES` 完全一致（8=8） | ✅ 一致，无偏差 |
| D2 | 白名单 ⊆ 引擎、⊆ 运行目录 | 8 个白名单项全部命中引擎与目录 | ✅ 无悬挂项 |
| D3 | 运行目录 ⊋ 白名单 | 目录 11 项，白名单 8 项；多出 `ast_edit` / `checkpoint` / `rewind` | 无害（代理按白名单生成）；说明 dump 名单与白名单未同步 |
| D4 | dump 名单 ≠ 运行目录 | 名单 13 项 → 目录 11 项，`hub` / `github` 未产出 | dump 脚本对失败项不阻断；接入后建议校验产物条数 |
| D5 | 孤儿产物 | `build/ide/generated/omp-tool-catalog.json`（6 项，生成于 10-12）在 `src/` 与 `scripts/` 中无任何引用 | 疑似陈旧产物；建议确认后清理 |
| D6 | 引擎工具未接入面较大 | 28 builtin + 3 hidden 中仅 8 项接入 | 多为设计选择（IDE 有自研等价物） |

### 验证结论

1. **已暴露的 8 个工具在「白名单 = 代理暴露 = 模型可见」链路上 1:1 一致**（D1、D2 通过）。
2. 偏差集中在**「目录 / dump 名单」与「白名单」解耦**：3 个目录冗余 + 2 个 dump 失败 + 1 个孤儿产物。
3. 接入 `debug` 时，**必须同时修改 ② 白名单与 ③ dump 名单**（仅改其一会导致 `UNKNOWN_TOOL` 或目录缺条目 fail-loud）。
