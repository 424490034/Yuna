# IDE 后台任务投递消息「身份分离」升级方案（Strategy 1）

- 状态：方案设计（未实施）；当前线上为 Strategy 2 渲染层护栏
- 范围：yuna IDE 对话（`src/renderer/packages/ide/src/features/yuna`、`src/main/utils/aiRuntime/ide/chat`、`src/main/utils/nodeServer/server/ideAsync`）
- 前置：Strategy 2 已落地（见「现状」与「与 Strategy 2 的关系」）

---

## 1. 背景

后台任务（async job）完成后，结果以一条 `role: 'user'` + `meta.asyncJob` 的消息落库，并触发新轮次投递。

由于对话的轮次锚点 / sticky 置顶机制只认 `role === 'user'`，该投递消息被误当作「用户轮次锚点」，其卡片被 `position: sticky` 吸顶并（因不透明背景 + `z-index: 8`）覆盖真实用户消息。

Strategy 2 已在**渲染层**用 `isAsideChatMessage()` 谓词把 aside 从轮次语义中排除，修复了该视觉缺陷。Strategy 1 则从**数据模型层**根治：让 aside 消息在存储层就具备独立的「显示身份」，只在「转模型消息」边界才映射为 `user`，从结构上杜绝同类回归。

## 2. 目标与非目标

**目标**
- aside 消息在存储/渲染层具备独立身份，任何 `role === 'user'` 判定都不会再误伤它。
- 模型侧行为**完全不变**：投递结果照旧作为用户输入喂给模型并续跑。

**非目标**
- 不改变投递时机、重试、retention、去重等任务生命周期语义。
- 不改变模型上下文内容。

## 3. 参考设计（外部 IDE 的消息身份分离）

参考实现把异步结果建模为独立消息身份（形如 `role: 'custom'` + `customType: 'async-result'` + `attribution: 'agent'`），并规定：**该身份仅在「转 LLM 消息」边界被映射为 `{ role: 'user', content }`**，其余层（存储、渲染、列表派生）一律按独立身份处理。这样显示语义与模型语义在数据模型上天然分离。

## 4. 现状（yuna）

### 4.1 身份合并
- 落库：`chatRpc.ts dispatchFollowUpEntry()` 写 `{ role: 'user', content, meta: { asyncJob } }`，随后 `dispatchTurn` 开新轮。
- 模型边界：`ideChatService.ts buildModelMessage()` 直接使用 `item.role`。
- 类型：`IdeChatHistoryItem` / `ChatMessage` 均为 `role: 'user' | 'assistant'` + 可选 `meta.asyncJob`。

### 4.2 主进程对「最后一条用户消息」的消费点（Strategy 1 必须全部兼容）

「模型上下文边界」不是单个函数。以下阶段都在消费「最后一条用户消息」，且**均发生在 `buildModelMessage` 之前或独立于它**：

| 阶段 | 位置 |
| --- | --- |
| `lastUserText`（技能 / 斜杠命令展开） | `ideChatService.ts` 约 L8336-8338 |
| `@` 引用展开 | `workspaceContextCore.ts` 约 L350-370 |
| 模板命令替换 | `ideChatService.ts` 约 L8375-8382 |
| 轮次上下文注入（git 快照 / 记忆） | `turnContextCore.ts` 约 L37-59 |
| 压缩摘要 + 提取式兜底 | `ideChatService.ts` 约 L874-897 / L1050-1159 |
| 侧栏 `hasUserMessages` / 标题 / 预览 / `isAwaitingReply` | `threadListSummary.ts` 约 L122、L407-435；`chatRpc.ts` 约 L2084、L2097 |
| provider 边界角色校验 | `aiRuntime/core/messageRules.ts` 约 L74-195 |

### 4.3 持久化
- electron-store 单键快照 `ide-yuna-chat`（`chatRpc.ts` 约 L380-398）。
- 索引型派生状态：`compactState.summarizedUpTo`、`memoryState.extractedAt`（`chatRpc.ts` 约 L2943-2952）。

## 5. 方案设计

### 5.1 数据模型（推荐：新增判别字段，不重构 role）

保留 `role: 'user' | 'assistant'` 不变，新增权威判别字段：

```ts
type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  status?: 'failed' | 'aborted';
  parts?: UserMessagePart[];
  /** 消息身份判别：'aside' = 后台任务结果投递（显示层独立身份，模型层仍映射为 user） */
  kind?: 'aside';
  /** 兼容保留：历史数据来源，迁移后以 kind 为权威 */
  meta?: { asyncJob?: ChatAsyncJobMeta };
};
```

- 选择「加字段」而非「加 role 值」：避免 `role` 三态扩散到全部 `role === 'user'/'assistant'` 判定与 provider 校验。
- `isAsideChatMessage()` 判据升级为 `message.kind === 'aside'`（兼容 `meta.asyncJob`，见迁移）。

### 5.2 主进程改造点（全部需将 aside 视为「本轮用户输入」）

- `buildModelMessage`：`kind === 'aside'` → 输出 `{ role: 'user', content }`。
- §4.2 表中**每一个**「最后一条用户消息」消费点：把「查找最后一条用户消息」统一改为「查找最后一条用户消息（**含** aside）」——即显式确认 aside 仍算用户输入。
- `messageRules`：确保映射后不存在第三个 role（因为 `role` 未变，天然满足）。
- 建议抽出单一 helper（如 `findLastUserInputIndex(messages, { includeAside: true })`）作为唯一入口，避免散落判定。

### 5.3 渲染层

- `isAsideChatMessage()` 判据切到 `kind === 'aside'`；Strategy 2 的 6 处排除点无需再改（谓词内部升级）。
- 渲染分支（`AgentChatPanel` 的 `m.meta?.asyncJob` 分支）改为按 `isAsideChatMessage(m)` 判定。

### 5.4 持久化迁移

- 在 `loadSnapshotFromStore` 增加**一次性原地改写**（index-preserving，禁止过滤/删除）：
  - `meta.asyncJob` 存在且无 `kind` → 置 `kind = 'aside'`。
  - 保留 `meta`（向后兼容读）。
- 迁移必须保持消息数量与顺序不变，否则 `compactState.summarizedUpTo` / `memoryState.extractedAt` 基线漂移。

## 6. 风险与回归面

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| **漏映射（最严重）** | 任一「最后一条用户消息」消费点未把 aside 计入 → 投递结果被排除出模型输入 → agent 盲回 | 单一 helper 收敛 + 逐点清单核对 + 集成测试 |
| 迁移破坏索引 | 过滤式迁移导致基线漂移 | 原地改写、保持长度 |
| 渲染层判据不一致 | `kind` 与 `meta.asyncJob` 双源冲突 | `kind` 为权威，`meta` 仅兼容 |
| 第三方/历史数据 | 老数据无 `kind` | 迁移 + 读侧兜底（`isAsideChatMessage` 同时认两源） |

## 7. 落地步骤（分阶段）

1. **数据模型**：`ChatMessage` / `IdeChatHistoryItem` 增加 `kind`；`isAsideChatMessage` 判据升级（兼容双源）。
2. **写入路径**：`dispatchFollowUpEntry` 落库时写 `kind: 'aside'`（保留 `meta`）。
3. **主进程兼容**：按 §5.2 逐点确认 aside 计入「用户输入」；抽 helper。
4. **持久化迁移**：`loadSnapshotFromStore` 一次性回填 `kind`。
5. **渲染层**：渲染分支判据切到 `isAsideChatMessage`。
6. **测试**：
   - 主进程：投递轮 `lastUserText` / `@` 展开 / 模板替换 / 轮次上下文注入 / 压缩 均命中投递消息。
   - 迁移：老快照加载后 `kind` 正确、消息长度不变、基线不漂移。
   - 渲染：Strategy 2 既有用例继续通过（谓词判据切换后行为不变）。
7. **验收**：`pnpm run typecheck` + `eslint`（改动文件）+ `jest` + `pnpm run rules:check`。

## 8. 升级触发条件

满足任一即应启动 Strategy 1：

1. 需要「仅展示、不进模型上下文」的 aside 类消息（如纯提示/通知）。
2. 计划引入更多自定义消息种类（系统通知、工具卡一等公民等）。
3. 需要 aside 类消息的**非线性**注入语义（步边界注入、不新起轮）。
4. Strategy 2 的渲染层护栏出现回归（同类误判反复出现）。

## 9. 与 Strategy 2 的关系

- **Strategy 2（已落地）**：渲染层护栏。谓词 `isAsideChatMessage()` 集中判定，6 处排除点（轮次锚点 / sticky / 内联重发 / 去重边界 / 重试回退）+ 主进程重发防御。
- **Strategy 1（本方案）**：数据层根因治理。落地后，渲染层谓词判据由 `meta.asyncJob` 切换为 `kind`，Strategy 2 的排除点无需再改。
- 二者可共存、渐进升级，互不阻塞。
