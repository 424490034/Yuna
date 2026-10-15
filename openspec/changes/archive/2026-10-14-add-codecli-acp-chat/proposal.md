# CodeCli ACP 对话接入（add-codecli-acp-chat）

## Why

yuna 对话目前只能驱动内置 AI 与 openclaw 网关，无法直接驱动用户已安装的编码 CLI（Claude Code / Gemini 系 / Codex 等）。调研确认：ACP（Agent Client Protocol）v1 稳定，`@agentclientprotocol/sdk` 已在项目中使用，openclaw 已有完整 ACP client 先例（fork + ndJsonStream + initialize/newSession/loadSession/prompt）；yuna 渲染层 segment / liveAgentBlocks / 流式快照机制已能覆盖 ACP 全部更新形态；参考项目 AionUi（渲染层）与 AionCore（Rust 后端）验证了同款架构并沉淀了生产级设计。

本变更目标：用户在编码 CLI 已选择模型供应商并启用、且打开该 CLI 的 ACP 开关后，可在 yuna 对话（仅新会话）选择该 CLI 作为执行引擎，走 ACP 直接驱动 CLI 子进程；IDE 全量回显；切到其他会话后台流式继续、切回继续回显。

## What Changes（概要）

- **主进程新建 `CodeCliAcpService`**（与 openclaw ACP 服务并行，不改造 openclaw）：进程 Spawn/收割、连接握手、Turn 终止判定、反向 RPC 防死锁、空闲挂起唤醒、Resume 三分支、配置自愈 Reconcile、权限路由、事件规范化与方言容错。
- **渲染层（yuna）**：Composer 二级选择器（agent/plan 模式下，不加新模式）、动态模型/模式选择器、segment 映射补齐、权限交互卡、会话切换回显与连接状态可见化。
- **preset 与配置**：`CodeCliToolPreset.acp` 字段、per-CLI `acpEnabled` 用户开关。
- **优化项 10 项全部纳入**：turn_gen 代次、消息队列、崩溃自动重启、YOLO 模式、连接状态可见化、上下文用量、prelude 注入、思考分离、stdin 串行化、多窗口广播预留。

功能点深度设计见 **附录 A**；参考项目逐点证据见 **附录 B**；补充关注点见 **附录 C**。

## Capabilities

### New Capabilities
- `codecli-acp-chat`: 定义 yuna 对话通过 ACP 驱动编码 CLI 的连接生命周期（spawn/挂起/唤醒/收割）、消息映射、权限交互、会话恢复与进程管理规范。

### Modified Capabilities
<!-- 无既有 capability 变更；openclaw ACP 链路保持不动。 -->

## Impact

- **代码**：
  - 新增 `src/main/utils/codeCliAcp/**`（service / connection / suspend / permission / registry / resume / reconcile / dialect / normalize）
  - 修改 `src/shared/data/presets/codeCliTools.ts`（acp 字段）、`src/shared/types/codeCli.ts`
  - 修改 yuna：`ComposerPlusMenu.tsx`（二级选择器）、`agentChatSegments.ts` / `liveAgentBlocks.ts`（segment 补齐）、`AgentChatPanel.tsx`（权限卡）、会话头状态徽标与底栏用量、CodeCli 工具设置卡（ACP 开关）
- **风险**：Windows 进程收割需实测（taskkill + 注册表双保险）；claude-code adapter 版本漂移（锁版本区间 + 启动前校验）；CLI 文档漂移（预设以实测为准）；渲染层重载需从主进程状态重建流式缓冲（openclaw recovery grace 先例）。
- **非目标**：不做 fs/terminal 反向 RPC 代理（CLI 自管）；不做团队多 CLI 编排；不做 A2A；不改造 openclaw。

## 决策记录

1. 空闲挂起默认 10 分钟（turnActive 门禁 + 权限到达 bumpActivity）。
2. 首批 CLI：claude-code（adapter）+ gemini 系/qwen（native，同一协议路径）先行，codex 次之，copilot 二期；每个编码 CLI 工具设置内新增 ACP 开关，用户自主决定启用。
3. adapter 安装交互：先弹确认再安装。
4. 参考项目沉淀的 10 项优化全部纳入。
5. 多会话并发上限：同时存活进程数默认 3，超限 LRU 挂起最久空闲会话（附录 C1）。
6. stop 中断语义：`session/cancel` 3s 未终结 → 判定卡死，kill + 自动重启一次（附录 C3）。
7. 消息持久化：落库规范化 segment 序列（与 CLI 无关），不存原始 ACP 事件（附录 C4）。
8. （design）所有 ACP 形态直接复用 AionUi/AionCore 实际设计（wire 行为以 AionCore adapter/conn 层为蓝本）；adapter 安装兼容 mise 体系：mise npm backend 装**精确版本 pin**（`npm:<pkg>@<pin>`）+ mise bin spawn，禁 npx。
9. （design）OpenCode 纳入一期（native，`opencode acp`）；prelude 复用 AionCore 设计（首条 prompt 注入 preset_context + skill index，默认开启+子开关）；首批 prompt text-only；CLI plan 走独立 segment 卡。

---

## 附录 A：功能点深度设计

> 以下为 open 阶段的深度展开（接口签名 / 数据结构 / 状态机），design 阶段将基于此产出 Design Doc 与 delta spec。

### A0. 核心数据结构（shared，主/渲染共用）

```ts
/** ACP 会话绑定：一个 yuna 线程 ↔ 一个 CLI ACP 会话 */
export interface CodeCliAcpBinding {
  threadId: string;              // yuna 会话线程 id
  cliId: CodeCli;                // 编码 CLI 标识
  acpSessionId: string | null;   // ACP sid（session/new 返回，持久化）
  model: string | null;          // 用户期望模型（desired）
  mode: string | null;           // 用户期望模式（desired）
  gen: number;                   // 连接代次：挂起重建/崩溃重启后 +1
  cwd: string;                   // 工作区目录（ACP cwd）
}

/** 会话级状态机状态 */
export type AcpSessionState =
  | 'idle'        // 未建连（新会话初始）
  | 'connecting'  // spawn + 握手中
  | 'active'      // 已连接（可能 turnActive）
  | 'suspending'  // 空闲挂起执行中
  | 'dormant'     // 已挂起（进程已杀，sid 保留）
  | 'recovering'  // 意外退出后的自动重启窗口
  | 'error';      // 连接失败/重启失败

/** 会话初始化返回（session/new 应用后） */
export interface AcpSessionInit {
  acpSessionId: string;
  models: AcpModelInfo[];        // CLI 上报可用模型
  currentModelId?: string;
  modes: AcpModeInfo[];          // CLI 上报可用模式
  currentModeId?: string;
  configOptions: AcpConfigOption[]; // select/boolean/string 动态配置
  authMethods: AcpAuthMethod[];  // initialize 上报认证方式
}
```

### A1. 进程 Spawn 与收割（ProcessRegistry + CliSpawner）

**职责**：fork CLI 子进程；注册表记录与孤儿收割；Windows 进程树强杀。

```ts
/** 进程注册表条目（文件型，崩溃恢复依据） */
export interface ProcessRegistryEntry {
  pid: number;
  threadId: string;
  cliId: CodeCli;
  registeredAt: number;          // epoch ms，兼做 PID 重用粗校验
}

/** 注册表：JSON 文件 + 写锁，位于 userData/codecli-acp/registry.json */
export interface ProcessRegistry {
  register(entry: ProcessRegistryEntry): void;
  unregister(pid: number): void;
  /** 启动时逐条校验（pid 存活 + 进程命令行含 preset.executable）后 taskkill /PID x /T /F */
  reapOrphansOnBoot(): Promise<void>;
}

/** spawn 输入：由 preset.acp + cliVirtualProviders 网关地址 + 模型名合成 */
export interface CliSpawnSpec {
  command: string;               // preset.executable 解析后的绝对路径
  args: string[];                // preset.acp.acpArgs（如 ['--acp']）+ adapter 入参
  env: Record<string, string>;   // 模型注入 env（base_url/api_key/model，键由 spawnEnvKeys 决定）
  cwd: string;
}
```

**要点**：
- kill 顺序：Windows `taskkill /PID <pid> /T /F`（整棵树，覆盖 CLI spawn 的孙进程）；非 Windows `detached` + `process.kill(-pid)`。
- kill 后轮询进程退出（上限 5s）再注销注册表；PID 重用防护：注销前校验进程启动时间早于 `registeredAt` 的存活窗口（尽力而为，兜底靠孤儿收割幂等）。
- IDE 退出：`app.on('before-quit')` → service.dispose() → 全部 kill + 注册表清空。

### A2. 连接握手（AcpConnection.initialize）

```ts
export interface AcpConnection {
  spawn(spec: CliSpawnSpec): Promise<void>;
  /** 握手：initialize → 返回 agent 能力；超时按 preset.acp.handshakeTimeoutMs（Gemini 系 70s / Codex 系 150s） */
  initialize(): Promise<AcpAgentInfo>;
  /** 新会话：session/new → 应用 models/modes/configOptions → 持久化 sid */
  newSession(cwd: string): Promise<AcpSessionInit>;
  /** 恢复会话：按 resumeKind 三分支，见 A6 */
  loadSession(sid: string): Promise<void>;
  /** 发起回合：阻塞至 prompt 响应（stopReason）——见 A3 */
  sendPrompt(blocks: AcpPromptBlock[]): Promise<{ stopReason: string }>;
  /** 中断当前回合：session/cancel */
  cancel(): Promise<void>;
  /** 强杀进程树（taskkill /T /F），Promise 在进程确认退出后 resolve */
  kill(): Promise<void>;
}
```

**要点**：
- `initialize` 传 `clientCapabilities: { fs: { read: false, write: false }, terminal: false }`——CLI 在共享 cwd 下自管文件与终端，宿主不代理反向 fs/terminal RPC。
- 握手失败自动重试一次；两次失败 → state='error'，事件推送错误分类（未安装/未登录/超时）。

### A3. Turn 终止判定与 stdout 单读者

**职责**：ACP 回合的终止信号是 `session/prompt` 请求的**响应体**（`stopReason`），不在 `session/update` 通知流里；所有 update 增量必须先于 terminal 折叠。

```ts
/** 主进程连接内的核心表 */
export interface PromptRuntime {
  /** jsonrpc 请求 id → 回合上下文；reader 认领响应并合成 TurnResult */
  pendingPrompts: Map<number, { threadId: string; resolve: (r: { stopReason: string }) => void; reject: (e: Error) => void }>;
  /** stdin 串行化硬约束（优化项 9）：同一连接同时仅一个 in-flight prompt */
  inFlightPrompt: { threadId: string } | null;
}
```

**reader 循环（stdout 单一有序消费者）伪码**：

```text
for each line of stdout:
  dialect.classify(cliId, line):        // A9 方言预解析
    'absorb'  → 转内部信号（session_end / compact-maxtoken），不进 jsonrpc
    'forward' → 继续解析
  parse jsonrpc:
  - { id, result } 且 pendingPrompts.has(id) → resolve({ stopReason })，delete，turnActive=false
  - { id, error }  且 pendingPrompts.has(id) → reject，delete，turnActive=false
  - { method: 'session/update' }            → normalize → onUpdate（先于 terminal 折叠的保证：同一有序流）
  - { method: 'session/request_permission' } → PermissionRouter.enqueue，写回响应（等待用户或超时）
  - { method: 其他 }（fs/*、terminal/* 等）  → 立即回 -32601（A4 防死锁）
  - 其他                                     → 忽略 + 日志
```

**发送约束**：`sendPrompt` 前检查 `inFlightPrompt`——非空时**不入队、直接拒绝**（队列职责归优化项 2 的 service 层消息队列，连接层保持简单）；`turnActive` 在 resolve/reject/异常路径全部复位（finally）。

### A4. 反向 RPC 防死锁

- 规则：reader 对每个 server-initiated 请求**必须回写响应**——`session/request_permission` 上抛；其余一律 `-32601`。
- 依据：CLI 端 fs/terminal 能力探测失败后会自行降级（共享 cwd 下 CLI 自管文件、走自身 shell 跑命令），宿主零代理成本。
- terminal 输出仍可通过 `tool_call` 的 update content 拿到（部分 CLI 以 terminal_output 形式推送），映射见 B3。

### A5. SuspendController 空闲挂起

**状态机**：

```text
idle ──startSession──▶ connecting ──握手成功──▶ active
connecting ──失败(重试1次)──▶ connecting
connecting ──二次失败──▶ error
active ──空闲>idleTtl(默认10min) 且 !turnActive 且 无 pendingPermissions──▶ suspending ──kill完成──▶ dormant
dormant ──prompt/手动wake──▶ connecting(load) ──成功──▶ active（gen+1）
active ──意外退出──▶ recovering ──重启窗口30s内重spawn+load成功──▶ active（gen+1）
                  └─重启失败──▶ error
active/idle ──closeSession / IDE quit──▶ closed（killOnDrop）
任意态 ──用户stop────▶（仅中断回合，不杀进程）
```

**实现要点**：

```ts
export interface SuspendController {
  /** 单锁两态：挂起判定与 dispatch 唤醒共用一把锁，杜绝 TOCTOU */
  trySuspend(): Promise<void>;
  wake(reason: 'prompt' | 'manual'): Promise<void>;
  /** 门禁：sendPrompt 前 set true，turn 结束（resolve/reject）finally 复位；turnActive=true 时永不挂起 */
  turnActive: boolean;
  /** 权限到达/用户交互时 bump，等待审批不计空闲 */
  bumpActivity(): void;
}
```

- 挂起期间存活：binding（含 sid）、事件 emitter（订阅方无感）、渲染层 inflight 快照。
- 挂起期间事件：推送一次 `state=dormant`，渲染层会话头徽标变"已挂起"。
- `killOnDrop`：closeSession / IDE 退出 / 用户删除会话 → 立即 kill + 注销。

### A6. ResumeStrategy 三分支

```ts
export type ResumeKind = 'meta' | 'load' | 'legacy';

/** 按 preset.acp.resumeKind 分派 */
export interface ResumeStrategy {
  meta(suspended: CodeCliAcpBinding): Promise<{ sid: string }>;
  // 实现：session/new，params._meta.claudeCode.options.resume = { sessionId, cwd }
  // ⚠️ CLI 可能返回全新 sid → onSessionReassigned(oldSid, newSid) → 更新持久化
  load(suspended: CodeCliAcpBinding): Promise<void>;
  // 实现：session/load { sessionId, cwd, mcpServers: [] }，保持原 sid
  legacy(suspended: CodeCliAcpBinding): Promise<void>;
  // 实现：不调任何恢复 RPC，直接以旧 sid 发 prompt（碰 CLI 自身恢复）
}
```

**兜底**：任一分支遇 `SessionNotFound`（CLI 升级/重启后 sid 失效）→ 清除持久化 sid → `session/new` 重建（新空会话），向渲染层推提示"CLI 会话已失效，已重建"；**禁止静默吞错**（吞错会导致后续每回合报错）。

### A7. Reconciler 配置自愈

```ts
export type ReconcileOp =
  | { kind: 'setMode'; value: string }
  | { kind: 'setModel'; value: string }
  | { kind: 'setConfigOption'; id: string; value: unknown };

/** 纯函数：desired（用户在 UI 选的）vs observed（CLI 上报 current）→ 最小幂等操作集 */
export function planReconcile(
  desired: { model?: string | null; mode?: string | null },
  observed: { model?: string | null; mode?: string | null },
  maxActions?: number,            // 默认 8
): ReconcileOp[];
```

- 触发时机：唤醒/重连后自动执行一次；用户切换模型/模式后执行并等待三态确认（见 B2）。
- `SessionNotFound` → 结构化上抛 → service 清 sid 重建；其他错误 best-effort 记日志继续（不阻塞回合）。
- 模式归一化：requested mode 先对 `modes.available` 做匹配（大小写/别名）再下发。

### A8. PermissionRouter

```ts
export interface PendingPermission {
  toolCallId: string;
  kind: string;                    // 权限类型（CLI 语义，原样透传）
  subject?: string;                // 对象（如文件路径）
  options: AcpPermissionOption[];  // allow_once/allow_always/reject_once/reject_always 等原样选项
  createdAt: number;
  epoch: number;                   // 单调递增，渲染层防过期误答
}

export interface PermissionRouter {
  enqueue(threadId: string, req: AcpPermissionRequest): void;   // 同 toolCallId 新请求 → 自动取消旧 responder
  listPending(threadId: string): PendingPermission[];           // IPC 供切回会话恢复卡片
  confirm(threadId: string, toolCallId: string, optionId: string, epoch: number): void;
  cancelAll(threadId: string): Promise<void>;                   // stop/kill 时调用
  /** 30 分钟超时定时扫描（60s tick）→ 自动 reject_once（做完整，不做半成品） */
  startTimeoutScanner(): void;
}
```

- 权限到达即 `bumpActivity()`（等待审批不计空闲）+ 推送事件（渲染层弹内联卡 + 会话列表"待确认"标记）。
- "始终允许"匹配规则：`kind + subject`，会话内生效（存内存 Map，随 binding 生命周期销毁）。
- YOLO 会话开关开启时：跳过 enqueue，直接自动选第一个 allow 类 option 响应（同时推送提示条）。

### A9. 事件规范化层与方言容错

```ts
/** sessionUpdate → 内部事件的统一形态（ide-chat:event 推送 payload 字段） */
export type NormalizedAcpUpdate =
  | { kind: 'message_delta'; text: string }
  | { kind: 'thinking_delta'; text: string }
  | { kind: 'tool_call'; toolCallId: string; title: string; kind: string; status: string; content?: AcpToolCallContent[]; rawInput?: string }
  | { kind: 'tool_call_update'; toolCallId: string; status?: string; content?: AcpToolCallContent[] }
  | { kind: 'plan_update'; entries: AcpPlanEntry[] }
  | { kind: 'available_commands_update'; commands: AcpCommandDef[] }
  | { kind: 'config_sync'; model?: string; mode?: string; usage?: { used?: number; total?: number } }
  | { kind: 'terminal_output'; toolCallId: string; chunk: string };

/** 推送封装 */
export interface AcpEventBus {
  publish(threadId: string, gen: number, seq: number, update: NormalizedAcpUpdate | AcpLifecycleEvent): void;
  // 多窗口预留（优化项 10）：向所有订阅该 threadId 的 webContents 广播
}
```

**方言预解析（DialectClassifier）**：

```ts
export interface CliDialect {
  /** 在 jsonrpc/SDK 解析之前按行分类：'forward' 进解析；'absorb' 转内部信号 */
  classify(cliId: CodeCli, line: string): 'forward' | { absorb: 'session_end' | 'compact_maxtoken' | 'other' };
}
```

- 所有 wire 形状以真实抓包为据（design/build 阶段各 CLI 实测），不靠推断；未识别变体一律 forward（不吞真错误）。
- 未知 `sessionUpdate` 变体按字符串匹配透传为 `{ kind: 'agent_specific', raw }`，渲染层降级显示原始 JSON 卡。

### B1. 渲染层：入口与二级选择器

```tsx
/** ComposerPlusMenu agent/plan 模式下新增分组（MODE_IDS 不动，不加新模式） */
export interface CodeCliMenuItem {
  cliId: CodeCli;
  name: string;
  enabled: boolean;
  disabledReason?: 'not_installed' | 'provider_inactive' | 'acp_off';
  /** enabled = installed && providerActive && acpEnabled（三级条件链，任一不满足显示引导文案） */
}
```

- **仅新会话可启动**：`hasConversation(threadId) === false` 时才渲染入口；已有历史会话隐藏并锁定（tooltip 说明）。
- 选中后写 `threadBinding: Map<threadId, { cliId, model?, mode? }>`（持久化到会话存储），会话后续消息锁定该 CLI。
- 开关关闭（acp_off）：已有 ACP 会话进入只读模式（历史可看，输入框禁用 + 说明）。

### B2. 动态模型/模式选择器

```ts
/** 会话头下拉数据源：CLI 上报优先，preset 静态表兜底 */
export interface AcpSessionConfig {
  models: AcpModelInfo[];
  currentModelId?: string;
  modes: AcpModeInfo[];
  currentModeId?: string;
  configOptions: AcpConfigOption[];
  /** 模型切换三态确认（异步切换不假装同步） */
  modelSwitchState: 'observed' | 'pending_next_turn' | 'command_ack';
}
```

- 切换流程：用户选模型 → UI 置 `pending_next_turn` → 发起 Reconcile → CLI 确认（config_sync 推送 currentModelId 命中）→ `observed`；Claude 特例：切换后下一条 prompt 注入模型变更提醒（CLI 方言，主进程处理）。
- Codex 特例：模式切换本地完成（沙盒级别），标记 `command_ack`。

### B3. segment 映射与回合状态机防御

**新增 segment kind**（复用 agentChatSegments 模型）：

```ts
export type AcpNewSegment =
  | { kind: 'terminal_output'; toolCallId: string; lines: string[] }   // command 卡降级展示
  | { kind: 'usage_bar'; used?: number; total?: number };              // 底栏轻量展示，缺数据隐藏
```

完整映射：`message_delta→markdown`、`thinking_delta→thinking`、`tool_call(_update)→tool_call segment（含 diff）`、`plan_update→plan_todo + AgentBottomTodoPanel`、`available_commands_update→composerSlashCommands 动态命令`、`config_sync→会话头徽标`、`terminal_output→command 卡`。

**回合状态机防御**（useStreamingChat 内，全部吸收自参考项目实战）：

```ts
export interface TurnStateMachine {
  turnFinishedRef: boolean;      // 防迟到大消息复活已完成回合
  lastActivityAt: number;        // 15s 无活动自动判完成（pendingPermissions 非空时暂停计时）
  finishDedupeWindowMs: 1000;    // 1s 内重复 finish 去重
}
```

### B4. 权限交互卡

```tsx
export interface MessageAcpPermissionProps {
  request: PendingPermission;
  onConfirm: (optionId: string) => void;   // 携带 epoch，主进程校验不匹配则丢弃并刷新列表
}
```

- 内联消息流卡片（非弹窗），四选项按钮；多请求按 enqueue 顺序排队渲染。
- 切回会话：`useEffect` 拉 `listPendingPermissions(threadId)` 恢复挂起卡片。
- 会话列表项标记：`pendingPermissions.length > 0 → '待确认'`；`turnActive → '进行中'`。
- YOLO 会话开关：会话头快捷开关 + 显著风险提示，开启后不再弹卡（主进程直接自动应答）。

### B5. 会话切换回显与连接状态

- 复用 `streamInflightSnapshot`（offThreadStreamDraftsRef）+ `useStreamingChat` 切换不清 inflight——ACP 子进程在主进程 fork，天然与 UI 解耦，切走后台流式继续。
- **连接状态徽标**（会话头）：`connecting / active / dormant / recovering / error` 五态 + dormant 态"立即唤醒"按钮。
- **gen 过滤**：事件 `payload.gen !== binding.gen` → 丢弃（防唤醒重建后旧代次僵尸流）。
- 渲染层重载（HMR/窗口刷新）：从 `binding + listPendingPermissions + 历史消息` 重建视图，inflight 流式缓冲由主进程 `state-snapshot` 事件重建（openclaw recovery grace 先例）。

### P. preset 与配置扩展

```ts
/** CodeCliToolPreset 新增（src/shared/types/codeCli.ts） */
export interface CodeCliAcpPreset {
  kind: 'native' | 'adapter';       // gemini系/qwen/copilot native；claude-code/codex adapter
  adapterPackage?: string;           // claude-code: @agentclientprotocol/claude-agent-acp（已核实 v0.89.x）
                                     // codex: @agentclientprotocol/codex-acp（已核实 v2.2.x）
  adapterVersionRange?: string;      // 锁版本区间，启动前 semver 校验
  /** adapter 型 spawn 命令形态：固定安装的 adapter bin（禁 npx，避 Windows shell 坑 + 锁版本） */
  acpBinName?: string;               // 如 claude-agent-acp / codex-acp
  acpArgs: string[];                 // native 附加参数（gemini 系版本相关：--experimental-acp / --acp）
  handshakeTimeoutMs: number;        // Gemini 系 70_000 / Codex 系 150_000
  resumeKind: 'meta' | 'load' | 'legacy';
  idleTtlMs?: number;                // 默认 600_000（10 分钟）
  authRequired?: boolean;            // 连接前校验登录态（失败引导 CLI 内登录）
  supportsStreaming?: boolean;
  supportsYolo?: boolean;            // Claude/Qwen true；Codex/Gemini false
  spawnEnvKeys?: string[];           // 模型注入 env 键名（cliVirtualProviders 网关）
}

/** 用户配置新增（持久化到现有 CodeCli 用户配置存储） */
export interface CodeCliUserAcpConfig {
  acpEnabled: boolean;               // 默认 false，用户自主开启
}
```

> **adapter 语义澄清（自查修正）**：claude-code 的 adapter（`claude-agent-acp`）是**基于 Claude Agent SDK 的独立 ACP agent**，并非包装用户已装的 claude CLI 进程——它读取 claude 配置体系与 `ANTHROPIC_BASE_URL/API_KEY` env（与 cliVirtualProviders 网关注入兼容），spawn 命令为 adapter bin 而非 `claude`。codex 的 `codex-acp` 同理包装 codex CLI。影响：adapter 型 CLI 的 `install` 语义 = 装 adapter 包（复用现有 npm 管道），模型流量仍经本地网关。

**优化项落点索引**：1 turn_gen（A0 binding.gen + B5 过滤）；2 消息队列（service 层 per-thread `promptQueue`，turnEnd 自动 shift 发出，IPC 支持编辑/删除/清空，发送异常保留部分输出）；3 崩溃自动重启（A5 recovering 态）；4 YOLO（A8/B4）；5 状态可见化（A5/B5）；6 用量展示（A9 config_sync.usage + B3 usage_bar）；7 prelude 注入（newSession 后 pendingPrelude，首条 prompt 前注入工作区路径 + AGENTS.md 摘要，可关）；8 思考分离（A9 normalize 层检测 CLI 特征标记拆分，渲染层拿到即已分离）；9 stdin 串行（A3）；10 多窗口广播（A9 EventBus 注释扩展点）。

---

## 附录 B：参考项目设计映射表

> 参考项目：AionUi（Electron 渲染层，仓库 `iOfficeAI/AionUi`）与 AionCore（Rust 后端，仓库 `iOfficeAI/AionCore`）。本表将附录 A 每个功能点回溯到参考项目的源码/PRD 证据。

### B.1 主进程功能点

| 功能点 | AionUi 证据 | AionCore 证据 | 适配说明 |
|---|---|---|---|
| A0 会话绑定 | — | `crates/aionui-session/src/backend/acp_conn.rs` P1「单逻辑会话单进程」 | threadId↔sid↔pid 三元组（A0 binding） |
| A1 进程收割 | `packages/desktop/.../agent-process-registry.ts` L160-236：Windows `taskkill /PID /T /F`、非 Windows kill 进程组 | `crates/aionui-ai-agent/src/manager/process_registry.rs` L15-30：文件型 JSON 注册表 + lock；`crates/aionui-process`：Job Object（KILL_ON_JOB_CLOSE）+ 创建时间 FILETIME 身份门控 + `proc_tree::escaped_descendants` 逃逸检测 | Node 侧取 taskkill + JSON 注册表组合（Job Object 等价 90% 收益），孤儿收割幂等 |
| A2 握手 fs=false | — | `acp_conn.rs`：`clientCapabilities.fs {read:false,write:false}`，反向 fs/terminal 一律 -32601 | 直接采纳 |
| A2 握手超时差异 | `docs/prds/conversations/acp/session.md`：Gemini 系约 70s、Codex 约 150s、首次失败重试一次 | — | preset.acp.handshakeTimeoutMs 按 CLI 配置 |
| A3 turn 终止判定 | — | `acp_conn.rs` P1/T1：`session/prompt` 响应体（stopReason）即终止；`pending_prompts` 映射；stdout 单一有序 reader 保证 update 先于 terminal 折叠 | 协议级关键差异，直接采纳（A3 reader 伪码） |
| A4 反向 RPC 防死锁 | — | `acp_conn.rs` A2/A3：reader 必须回写响应；`session/request_permission` 上抛、其余 -32601；A1：sessionUpdate 按字符串匹配防 SDK 封闭枚举 panic | 直接采纳 |
| A5 空闲挂起 | `session.md` F-SESSION-05：空闲默认 5 分钟释放，下次发消息 loadSession 无感重连 | `crates/aionui-session/src/backend/suspend.rs` F-4：Active⇄Dormant 单锁两态；`turn_active` 门禁 L133-155（回合中绝不挂起）；唤醒配方=重 spawn+`session/load`；kill_on_drop；`idle_scanner.rs`：solo 10min / team 30min / 1min tick | 取 AionCore 机制 + 10min 默认；权限到达 bumpActivity（AionCore 有、AionUi 漏） |
| A6 resume 三分支 | — | `crates/aionui-ai-agent/src/manager/acp/agent_session_flow.rs` L107-120：claudeCode meta resume（新 sid 需持久化）/ session/load / legacy 三分支；SessionNotFound → 清 sid → session/new 重建 | 直接采纳（A6） |
| A7 reconcile | `docs/prds/conversations/acp/config.md`：模型切换三态 observed/pending_next_turn/command_ack；Claude 切换后下一条注入提醒；Codex 本地切 | `agent_reconcile.rs` L14-41：plan_reconcile 纯函数、最小幂等操作集、≤8 上限、SessionNotFound 结构化上抛（教训 ELECTRON-1HQ：静默吞错导致每回合报错） | 两者合并：AionCore 机制 + AionUi 三态确认（B2） |
| A8 权限路由 | `packages/desktop/.../PermissionRequestPanel.tsx` L72-106：epoch 校验防过期误答；`permissions.md`：排队展示、始终允许按 类型+对象 会话内有效、30 分钟超时（**实现为半成品**——createdAt 预留无扫描）、YOLO 按 CLI 能力展示 | `permission_router.rs` L27-34：pending map 按 tool_call_id 持 oneshot responder + 可恢复 Confirmation（`get_confirmations()` 供切回恢复卡片）；同 id 新请求取消旧；stop/kill cancel_all；到达 bump_activity；自动应答团队 MCP | AionCore 结构 + AionUi epoch；超时扫描做完整版（吸取半成品教训） |
| A9 事件规范化 | `packages/desktop/.../useAcpMessage.ts` L254-458：后端规范化消息类型（thought/thinking/start/finish/agent_status/acp_permission/acp_model_info/acp_context_usage）→ 渲染层状态机 | `crates/aionui-ai-agent/src/protocol/events/translate.rs`：sessionUpdate → 内部事件翻译；`protocol/acp_dialect.rs` L1-24：SDK 解析前 Forward/Absorb 预分类（CodeBuddy 私有 session_end、compact-maxtoken），wire 形状以真实抓包为据 | 规范化层 + 方言预解析（A9） |

### B.2 渲染层功能点

| 功能点 | AionUi 证据 | 适配说明 |
|---|---|---|
| B1 入口/自定义 agent | `acpTypes.ts` L10-14：CustomAgent 表单（name/avatar/command/args/env）；`agent_metadata` 数据驱动非硬编码 switch | 简化为 preset.acp 数据驱动 + 三级条件链选择器 |
| B2 动态配置 | `acpTypes.ts` L170-266：session/new 返回 config_options（select/boolean/string）+ modes（available_modes/current_mode_id）+ available_models，UI 动态渲染不硬编码模型表 | 上报优先 + preset 静态兜底 + 三态确认 |
| B3 segment/回合防御 | `useAcpMessage.ts`：turnFinishedRef 防迟到大消息复活、15s 无活动自动判完成（权限等待除外）、1s 内重复 finish 去重；`MessageAcpTerminalOutput.tsx` 终端输出专卡；`display.md`：思考自动分离、plan 复用同区域、diff 工具卡、上下文用量三类 CLI 兼容 | 映射表（B3）+ 状态机防御全收 |
| B4 权限卡 | `permissions.md`：内联卡片四选项、顺序排队、stop 可取消挂起请求 | epoch + listPending 恢复 + 会话列表标记 |
| B5 状态可见化 | `session.md` F-SESSION-02：进入会话显示"连接中"自动连接+恢复；F-SESSION-04：断连不立即重连，下次发消息触发 | 徽标五态 + dormant 手动唤醒 |
| P preset/adapter 声明 | `examples/acp-adapter-extension/aion-extension.json`：`{ connectionType:'cli', cliCommand, acpArgs:['--acp'], authRequired, supportsStreaming }` 插件可贡献新 ACP agent；`agent-skill-discovery.md`：native_skills_dirs 分级降级；Codex skills 目录文档漂移（`.codex/skills` vs `.agents/skills`） | CodeCliToolPreset.acp 字段（含 authRequired/supportsStreaming/supportsYolo）；文档漂移进风险清单 |

### B.3 优化项证据

| 优化项 | 证据 | 说明 |
|---|---|---|
| 1 turn_gen 代次 | AionCore `suspend.rs`：turn_gen 区分挂起前后事件代次 | binding.gen + 渲染层过滤 |
| 2 消息队列 | AionUi `messaging.md`：回合中入队、结束自动发出、可编辑/删除/清空、发送异常保留部分输出 | service 层 per-thread 队列 |
| 3 崩溃自动重启 | AionUi `reliability.md`：crash restart window；AionCore supervisor：崩溃重启收割 | recovering 态（30s 窗口重试一次） |
| 4 YOLO | AionUi `permissions.md`：按后端能力展示（Claude/Qwen 有、Codex/Gemini 无），自动选第一项 | preset.supportsYolo + 会话级开关 |
| 5 状态可见化 | AionUi `session.md` F-SESSION-02/04 | 徽标五态 + 手动唤醒 |
| 6 用量展示 | AionUi `display.md`：acp_context_usage 实时/回合末/无上限三类 | usage_bar 缺数据静默隐藏 |
| 7 prelude 注入 | AionCore `agent_session_flow.rs`：open_session_new 后 mark pending prelude（首条 prompt 注入 preset_context + skill index） | 注入工作区路径 + AGENTS.md 摘要 |
| 8 思考分离 | AionUi `display.md`：部分 CLI thinking 嵌正文需拆分 | A9 normalize 层拆分 |
| 9 stdin 串行 | AionCore `acp_conn.rs`：共享 stdin 有序写入、单 in-flight prompt | 连接层硬约束 |
| 10 多窗口 | AionCore 事件广播总线设计 | EventBus 预留扩展点 |

### B.4 参考项目教训（直接进风险清单）

1. **权限超时半成品**（AionUi permissions.md）：PRD 承诺 30 分钟超时但实现只预留 createdAt 无定时扫描——我们要做就做完整（A8 startTimeoutScanner）。
2. **静默吞错反噬**（AionCore ELECTRON-1HQ）：reconcile 吞掉 SessionNotFound 导致下游每回合报错——结构化上抛触发重建（A6/A7）。
3. **CLI 文档漂移**（AionUi agent-skill-discovery.md）：Codex skills 目录官方文档不一致——所有预设 wire 形状以实测抓包校准。
4. **连接超时不可全局化**（AionUi session.md）：70s vs 150s 差异巨大——按 CLI 配置（preset.acp.handshakeTimeoutMs）。

### B.5 自查批判核实结论（npm/官方文档核实，2026-10-13）

| # | 薄弱点 | 核实结果 | 处置 |
|---|---|---|---|
| 1 | adapter 包名是否虚构 | ✅ `@agentclientprotocol/claude-agent-acp` v0.89.x（115 dependents）、`@agentclientprotocol/codex-acp` v2.2.x 均真实存在；zed 旧包已废弃迁移 | preset 已写实包名+版本区间 |
| 2 | claude-code adapter 形态误判 | ⚠️ `claude-agent-acp` 是 **Agent SDK 驱动的独立 ACP agent**，非包装 claude CLI 进程；读取 claude 配置体系与 ANTHROPIC_* env | 已修正（见 P 节语义澄清） |
| 3 | gemini ACP flag 版本漂移 | ⚠️ 新版 `--acp`、旧版 `--experimental-acp` 两种形态并存 | preset 按版本配置 + T29 实测校准 |
| 4 | 首批范围遗漏 | ℹ️ qwen code（`--acp`，gemini fork）、GitHub Copilot CLI（`--acp`）均原生支持 ACP | qwen 纳入首批（同 gemini 路径）；copilot 二期（provider-less 登录型） |
| 5 | prompt 输入格式未定义 | 开放问题：ACP prompt blocks 支持 text/image/resource_link，各 CLI 图片支持不一 | design 阶段定：首批 text-only，图片块拒绝并提示 |
| 6 | plan_update 与 yuna plan 模式混淆 | 开放问题：ACP plan/todo 与 yuna plan 模式是两个概念 | design 阶段定：CLI plan 走独立 segment 卡，不进 yuna plan 模式状态 |
| 7 | C1 并发上限 3 无实测依据 | 接受为初始常量（claude adapter node 进程内存可观） | 可配置化预留，T32 实测校准 |
| 8 | resume 行为未实测（gemini load 型假设） | gemini/qwen 的 session/load 支持仅文档推断 | resumeKind 设计为 preset 可配，T29/T30 实测回填 |

> 批判 #1-4 已消化进正文；#5-8 转入 design.md 开放问题与 tasks.md 实测任务（T29-T32）。

---

## 附录 C：补充关注点（参考项目未覆盖，本项目补齐）

### C1. 多会话并发资源上限

- 同时 active（进程存活）的 ACP 会话数上限：**3**（常量，后续可配置化）。
- 达到上限时新会话启动 / dormant 唤醒 → 触发 LRU 挂起：从现有 active 会话中选「最久空闲且 !turnActive 且无 pendingPermissions」者执行挂起；全部不可挂起 → 返回明确错误提示（"最多同时运行 N 个编码 CLI 会话"）。
- 与 A5 关系：SuspendController 管单会话生命周期；上限调度在 service 层做。

### C2. CLI 进程日志采集

- stdout/stderr 按 threadId 落滚动日志：`userData/codecli-acp/logs/<threadId>.log`，单文件 5MB 上限保留 3 个轮转；ACP 协议走 stdout，**stderr 独立采集**（CLI 诊断信息金矿，AionCore 同样重视）。
- 连接错误事件（state=error）附带最近 stderr 尾部摘要（≤2KB），渲染层错误卡可展开查看。
- 日志脱敏：spawn env 中 api_key 类值在日志中强制掩码。

### C3. 用户 stop 的中断语义

- stop 按钮 → `session/cancel`（不杀进程），已产生输出保留，回合以 `stopReason='cancelled'` 正常终结（走 A3 响应路径或 update 流的 cancel 通知）。
- 升级策略：cancel 发出后 3s 内回合未终结（reader 未见 stopReason）→ 判定 CLI 卡死 → kill 进程 + 进入 recovering 自动重启一次（复用 A5）。
- stop 期间 pendingPermissions → `cancelAll()`（避免卡死在权限等待）。

### C4. 消息持久化格式

- ACP 会话消息与内置 AI 消息共用现有 yuna 消息存储，新增元数据字段：`source: 'codecli-acp'`、`cliId`、`bindingGen`。
- **落库的是规范化后的 segment 序列**（A9 NormalizedAcpUpdate 折叠产物），不存原始 ACP 事件——保证存储格式与 CLI 无关，历史消息可跨 CLI 版本稳定渲染。
- 落库时机：回合终结（stopReason 到达/15s 超时判定）时统一 flush；流式过程仅存活于主进程内存 + 渲染层 inflight 快照。挂起/唤醒不丢消息（sid 与持久化消息均在）。

### C5. 认证失效处理

- `initialize` 响应含 `authMethods` 且 CLI 标记需认证 → 直接进入 error 态，错误分类 `auth_required`，渲染层展示 preset.loginHint（复用现有 qoder/copilot 的 loginHint 机制）。
- 会话中途认证失效（CLI 推送错误或 prompt 响应 401 语义）→ 推送同分类提示，不自动重试登录。

### C6. 事件背压与节流

- 主进程：每个事件 `seq` 单调递增，渲染层收到 `seq <= lastSeq` 的事件直接丢弃（乱序/重复防护，与 gen 过滤叠加）。
- 渲染层：message/thinking delta 沿用现有 rAF 批处理合并渲染（liveAgentBlocks 已有），不逐事件 setState。
- 主进程不缓冲历史事件（发布即忘），切回会话靠持久化消息 + inflight 快照重建，不重放事件流。

### C7. 删除会话的竞态

- 删除 ACP 会话时若 turnActive：先 `session/cancel` → 等 3s（与 C3 升级策略一致）→ kill + 注销注册表 + 清 binding；渲染层立即移除会话（不等进程退出）。

### C8. 安全边界

- spawn env（含 api_key/base_url）仅存在于子进程环境，不回传渲染层。
- 权限确认卡仅在绑定该 threadId 的窗口渲染（多窗口场景隔离）。
- CLI 子进程 cwd 锁定为当前工作区，不接受会话中途变更 cwd 的请求（ACP 无此语义，防御性声明）。
