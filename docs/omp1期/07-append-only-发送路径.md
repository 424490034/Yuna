# 07 — WS-F：append-only 发送路径（设计）

> 任务明细见 [01-工作量总表](./01-工作量总表.md#ws-f-append-only-发送路径11-任务--200-人日)。本期最大工作量项，触及两个热点文件。

## 1. 目标

把「发送路径」从**每轮重建并原地改写消息数组**改为**从只增不改的条目日志派生**，同时保证：
- 历史条目不丢（压缩不再物理删除消息）
- 发送字节序列稳定（provider 前缀缓存命中最大化）
- 落库与发送口径一致（可双向核验）

## 2. 现状锚点

| 位置 | 现状 |
|---|---|
| `ide/chat/ideChatService.ts:12380–12500` | step 循环：`prepareStep` 内调用 `compactModelMessagesForStep`，**返回重写后的消息数组** |
| `ide/chat/ideChatService.ts:1912/1922/2025` | 发送前 `compactHistoryForSend` 三处调用（裁剪口径统一入口） |
| `ide/chat/chatContextCore.ts`（80KB，~1800 行） | 压缩/裁剪/摘要/估算全部围绕**可变数组**实现 |
| `ide/session/sessionEntriesCore.ts` | **持久化侧已是条目模型**（12 类条目），发送侧未迁 → 两侧模型不一致是本项根因 |
| `ide/chat/chatContextCore.ts` + `ideChatService.ts` | 历史教训：存在**两个同名** `chatContextCore.test.ts`（`ide/__tests__/` 与 `ide/chat/__tests__/`），断言大量重叠，改造期必须同跑 |

## 3. 设计

### 3.1 不变量清单（F0 产出，此处给骨架）

| # | 不变量 | 现状判定点 |
|---|---|---|
| I1 | 消息顺序与入列顺序一致 | 发送数组顺序 |
| I2 | 工具调用与工具结果始终配对 | 裁剪不得切断配对 |
| I3 | 已发送历史不可变（只可追加标记） | 数组原地改写违反 |
| I4 | 压缩不删除条目，只追加压缩记录 | `prev.slice(retainedFrom)` 物理删除违反 |
| I5 | 裁剪记录可回溯（谁、何时、裁了多少） | 现无记录 |
| I6 | 发送内容 = 落库内容（可双向核验） | 现无核验 |
| I7 | 前缀字节在多轮间稳定 | 数组重建不保证 |
| I8 | 相同条目集 → 相同字节序列 | 需快照测试锁定 |
| I9 | steer/摘要/裁剪标记不破坏工具配对 | — |
| I10 | 未知条目类型被安全忽略（向前兼容） | — |
| （共 ≥15 条，F0 补全） | — | — |

### 3.2 条目模型（F1）

```ts
// info 上下文条目基类
export interface ContextEntryBase {
  // info 条目唯一标识
  id: string;
  // info 条目序号（单调递增）
  seq: number;
  // info 创建时刻
  createdAt: number;
}

// info 消息条目
export interface MessageContextEntry extends ContextEntryBase {
  type: 'message';
  // info 消息载荷
  message: ModelMessage;
}

// info 压缩条目：标记此前一段历史已被摘要替代
export interface CompactionContextEntry extends ContextEntryBase {
  type: 'compaction';
  // info 覆盖范围起点（含）
  fromSeq: number;
  // info 覆盖范围终点（含）
  toSeq: number;
  // info 摘要内容
  summary: string;
  // info 摘要来源线路
  line: 'local' | 'anthropic-messages' | 'openai-responses';
}

// info 预算裁剪条目：标记某工具结果被裁剪
export interface BudgetTrimContextEntry extends ContextEntryBase {
  type: 'budget-trim';
  // info 目标消息序号
  targetSeq: number;
  // info 释放 token 数
  freedTokens: number;
  // info 裁剪占位标识
  placeholder: string;
}

// info steer 条目：用户中途注入
export interface SteerContextEntry extends ContextEntryBase {
  type: 'steer';
  // info 注入内容
  content: string;
  // info 注入来源
  source: 'tool-boundary' | 'stream-phase' | 'idle';
}
```

条目族：消息 / 压缩 / 裁剪 / steer / 模式切换 / 重置边界 / 标签（对齐 `sessionEntriesCore.ts` 既有类型）。

### 3.3 上下文构建器（F2）

纯函数：`buildContext(entries, options) → ModelMessage[]`

处理顺序（**顺序即语义，不可调换**）：
1. 遍历条目，遇 `compaction` → 用摘要替换其覆盖区间
2. 遇 `budget-trim` → 替换目标消息为占位
3. 遇 `steer` → 作为用户消息插入到对应位置
4. 输出数组**不含**压缩/裁剪/标签类条目本身

同一输入必须产出**同一字节序列**（快照测试锁定，支撑前缀缓存）。

### 3.4 写入路径改造（F3/F4）

| 现状 | 改造后 |
|---|---|
| 压缩时 `prev.slice(retainedFrom)` 物理删除消息 | 追加 `CompactionContextEntry`，原消息**保留在条目日志**中（发送时不再出现） |
| 预算裁剪直接改写消息文本 | 追加 `BudgetTrimContextEntry`，构建器负责替换 |
| 裁剪占位文本硬编码在多处 | 占位统一定义（与 WS-A/B 的折叠占位一致） |

### 3.5 发送路径接线（F5）

- `ideChatService.ts` 的 step 循环：不再返回「重写后的消息数组」，改为**返回条目派生结果**
- 压缩/裁剪决策点从「操作数组」改为「追加条目」
- 兼容期保留旧路径开关（`appendOnlyContext.enabled`），便于回退

### 3.6 稳定前缀（F7）

```ts
// info 稳定前缀快照
export interface StablePrefixSnapshot {
  // info 系统提示词片段
  systemPrompt: readonly string[];
  // info 工具定义指纹
  toolsFingerprint: string;
  // info 快照版本
  version: number;
}
```

- 首次构建后冻结；工具集变化（MCP 重连、插件启停）时 `invalidate()`
- 指纹变化检测：工具名/描述/参数 schema 的稳定 hash

### 3.7 估算 memo（F8）

缓存键 `(条目 id, 内容指纹, 编码族版本)`；与 WS-E 的 tokenizer 门面共用缓存，避免二次重复。

### 3.8 落库双向核验（F6）

`entryConsistency.ts`：比较「落库条目序列」与「发送派生条目序列」，不一致时产出差异报告并落日志（不阻断会话）。

### 3.9 旧会话兼容（F9）

- 旧会话读取：按现有数组 → 转换为条目序列（一次性格式化转换，转换标记入条目）
- 降级路径：条目模型异常时回退旧数组路径（开关控制）

## 4. 关键决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 是否保留原消息 | 保留（不物理删除） | 条目模型的核心价值；摘要只是「发送视图」的投影 |
| 裁剪是否也走条目 | 是 | 否则裁剪仍会原地改写，破坏不变量 I3 |
| 兼容期长度 | 全期保留旧路径开关 | 重写级改动必须可回退 |
| 构建器是否纯函数 | 是 | 可快照测试、可并行验证 |
| 顺序语义 | 压缩 > 裁剪 > steer | 压缩先于裁剪可避免对已消失内容重复裁剪 |

## 5. 风险与应对

| 风险 | 等级 | 应对 |
|---|---|---|
| R4 回归面巨大（12k 行服务 + 80KB 核心） | 高 | 11 任务分步；每步保留旧路径；每步跑**两个**同名测试文件 |
| 前缀稳定性被破坏导致缓存命中率下降 | 中 | F7 + F11 基线对比，命中率不劣化方可放行 |
| 条目与落库不一致 | 中 | F6 双向核验 + 差异告警 |
| 双同名测试文件遗留 | 中 | WS-H H1 收敛；改造期强制同跑 |
| 旧会话打不开 | 中 | F9 转换器 + 降级路径 + 回归用例 |

## 6. 验收证据

1. 不变量测试：I1–I10 逐条断言（F0 补全至 ≥15 条）
2. 快照测试：`buildContext` 输出字节快照
3. 回归：改造前后同场景的历史可见性、工具配对、摘要内容逐项对比
4. 性能：每轮重建耗时 ≤ 基线 +10%；前缀缓存命中率不劣化（F11）
5. 门禁：`npx jest src/main/utils/aiRuntime/ide`（**含两个同名测试文件**）+ `pnpm run typecheck` + `pnpm run rules:check`
