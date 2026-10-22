# Wave 4 / Wave 5 / Wave 6 证据（协议健壮性 · 编排 · 交互与验收）

> 变更：`2026-10-21-ide-kernel-runtime-phase1`
> 覆盖：Wave 4（T4.6 ~ T4.8，T4.1 ~ T4.5 按 A6 跳过）、Wave 5（T5.1 ~ T5.10）、Wave 6（T6.1 ~ T6.7）

---

## 1. Wave 4 · 协议与压缩

### 1.1 交付物

| 文件 | 行数 | 职责 |
|---|---|---|
| `ide/chat/nativeCompaction/responsesCompactionRequestCore.ts` | 92 | Responses 压缩触发项：构造与追加（未启用时返回原引用，字节不变） |
| `ide/chat/nativeCompaction/responsesCompactionParseCore.ts` | 194 | 压缩输出项流式解析、唯一性 / 签名 / 预算校验、尾段原样回放 |
| `core/oneshotRetryCore.ts` | 81 | 一次性重试（最多 2 次尝试，不重复扣费） |
| `core/transformMessagesCore.ts` | 96 | 历史变换：去重 + 稳定 id 补齐，顺序不变 |
| `core/thinkingReplayCore.ts` | 82 | 思考回放：截断 / 缺签名 / 空思考丢弃，原因可观测 |

### 1.2 跳过项（A6）

| 任务 | 跳过原因 | 依据 |
|---|---|---|
| T4.1 ~ T4.5 | T0.2 探针判定契约 `mismatch` 且本机无官方 `anthropic` 端点凭据 → 原生压缩整线不实现，转本地摘要 | `docs/omp1期/evidence/Wave0-T0.2.md`、启动包 §2 A6 |

> 已为后续恢复预留：`CompactionContextEntry` 含 `line` / `signature` 字段；尾段原样回放原语 `replayTailVerbatim` 已实现并有单测。

### 1.3 对照检查

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | 仅启用压缩触发时追加重启项；常规轮次零改动 |
| C2 | 输入输出口径一致 | ✓ | 压缩项字段（type/summary/signature/kept_tokens）与 Responses 契约一致 |
| C3 | 边界与失败语义一致 | ✓ | 0 项 / 多项 / 缺签名 / 超预算分别判失败；未知事件不破坏流 |
| C4 | 持久化形态一致 | ✓ | 压缩项可 JSON 序列化（`raw` 保留原始载荷） |
| C5 | 与本仓既有模块无重复实现 | ✓ | 复用既有 Responses 请求体与 SSE 解析器所在目录，未另建协议栈 |
| C6 | 非公开资产等效实现 | ✓ | 复用公开协议契约 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 21 例（含 0/多项、缺签名、超预算、未知事件、不可重试、截断思考） |

---

## 2. Wave 5 · 任务执行与编排

### 2.1 交付物

| 文件 | 行数 | 职责 |
|---|---|---|
| `ide/chat/providerConcurrencyCore.ts` | 219 | provider 级并发配额：排队、放行、释放、取消 |
| `ide/subagents/spawnPolicyCore.ts` | 206 | 派生策略：深度 / 并发 / 预算三闸 + 回压 |
| `ide/chat/failureAttributionCore.ts` + `failureAttributionRules.ts` | 239 / — | 失败三维归因 + 修复建议 |
| `ide/chat/asyncJobReviveCore.ts` | 135 | 后台任务复活（resume / discard）+ 槽位泄漏检出 |
| `ide/chat/worktreeIsolationCore.ts` | 220 | 工作树隔离执行 + 结果回收 |
| `ide/subagents/subagentRetryCore.ts` | 239 | 子代理五段闭环 + 指数退避 |
| `ide/chat/planStateCore.ts` / `planApprovalCore.ts` / `planAutosaveCore.ts` / `planProtectionCore.ts` / `planHandoffCore.ts` | 84 / 40 / 88 / 82 / 130 | 计划门五件套 |
| `ide/chat/contextOverflowFallbackCore.ts` | 123 | 超限兜底：压缩 → 重试 → 降级换模型 |
| `ide/session/autoResetCore.ts` | 86 | 会话自动重置判定 |
| `ide/session/sessionGcCore.ts` | 96 | 会话 GC（双阈值 + dry-run） |
| `ide/session/sessionWriteGuardCore.ts` | 128 | 会话级写冲突（乐观并发） |
| `ide/chat/sideTurnCore.ts` | 104 | 侧路轮历史隔离 |
| `ide/session/sessionReloadCore.ts` | 117 | 重启后会话重载与续跑 |

### 2.2 对照检查（按任务）

| 任务 | C1 | C2 | C3 | C4 | C5 | C6 | C7 | 关键证据 |
|---|---|---|---|---|---|---|---|---|
| T5.1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 超限排队不抛错；FIFO 放行；释放幂等；signal 取消 |
| T5.2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 深度/并发/预算三闸；回压不报错；说明含数字 |
| T5.3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 环境→工具→模型判定；4xx/429/5xx/超时/额度分别给建议 |
| T5.4 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | resume/discard 两策略；心跳超时；`leakedSlots` |
| T5.5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 隔离目录须在主工作区外；清理失败不丢结果 |
| T5.6 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 五段闭环判定；指数退避；上限停止重试 |
| T5.7 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 非法迁移 `ok=false` 不抛错；执行期改写拒绝 |
| T5.8 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 压缩→重试→降级三段；全失败带 warning |
| T5.9 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | GC 活跃永不清理；写冲突版本判定；侧路轮按线程隔离 |
| T5.10 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 活跃窗口续跑；超窗只读；开关可关 |

> 说明：以上模块为**独立内核件**（纯函数 / 工厂），接线点由主控登记（见 §4 待接线清单）；
> 本轮未改动既有编排主链（`asyncJobManagerCore` / `ideTeamOrchestrator`），避免高风险回归。

---

## 3. Wave 6 · 交互与验收

### 3.1 交付物

| 文件 | 行数 | 职责 |
|---|---|---|
| `ide/chat/streamingSteer/steerQueue.ts` | 133 | steer 队列：接受 / 延迟 / 顺序 / 容量 |
| `ide/chat/streamingSteer/streamingSteerCore.ts` | 71 | 流式期 steering：中止保全 + 不完整标记 |
| `ide/chat/contextReportCore.ts` | 123 | 上下文报告（来源级归因） |
| `scripts/check-gates.mjs` | 88 | 门禁固化：一条命令四项结论 |
| `ide/__tests__/chatContextCoreLegacyCases.test.ts` | 967 | 历史断言归档（T6.5） |
| `docs/omp1期/evidence/cdp-Wave1-6.md` | — | CDP 验证项（T6.6） |

### 3.2 对照检查（按任务）

| 任务 | 结论（C1~C7） | 关键证据 |
|---|---|---|
| T6.1 | 全 ✓ | FIFO 接受；延迟后同轮不注入；新一轮解除延迟；容量保护 |
| T6.2 | 全 ✓ | 中止保留已产出；不完整标记幂等；下一步立即消费 |
| T6.3 | 全 ✓ | 来源降序 + 占比 + 最高占用 + 结论文案；按类型聚合 |
| T6.4 | 全 ✓ | `pnpm run check:gates` 输出四项结论与「合计 N/M 通过」；失败退出码 1 |
| T6.5 | 全 ✓ | 仅存一份 `chatContextCore.test.ts`；两文件无重复用例；归档文件保留全部历史断言（153 用例同跑全绿） |
| T6.6 | 全 ✓ | 每 Wave ≥1 条 CDP 项；实机未启动 → 全部标「待实机」 |
| T6.7 | 全 ✓ | 9 条判据逐条判定见执行报告 §6 |

---

## 4. 待接线清单（下一轮，非本轮范围）

| 内核件 | 建议接线点 | 说明 |
|---|---|---|
| `providerConcurrencyCore` | `core/llmTransportCore` 请求发出前 | 需主控评估与既有 `fetchRetryQuotaCore` 的职责边界 |
| `spawnPolicyCore` / `subagentRetryCore` | `ide/chat/subAgentCore` + `ideAsyncJobs` | 派生入口与回传通道需联调 |
| `asyncJobReviveCore` | `ide/chat/asyncJobManagerCore` 启动恢复 | 需与会话重载顺序对齐 |
| `plan*Core`（五件） | `ide/chat/planDraftCore` + `chatRpc` 计划动作 | 复用既有草案存储，替换状态判定 |
| `contextOverflowFallbackCore` | `ideChatService` 错误分支 | 与既有 overflow 分支合并 |
| `autoResetCore` / `sessionGcCore` / `sessionWriteGuardCore` / `sessionReloadCore` | `chatRpc` 会话生命周期 | 需与 JSONL 写入路径联调 |
| `steerQueue` / `streamingSteerCore` | `ide/chat/ideAsyncJobs` + `ideChatService` | 替换既有 steer 出队逻辑 |
| `contextReportCore` | 渲染层上下文报告视图 | 需 UI 侧消费接口 |
| `failureAttributionCore` | 失败事件推送处 | 渲染层展示建议 |

---

## 5. 门禁输出

| 门禁 | 命令 | 结果 |
|---|---|---|
| Wave 4~6 单测 | `npx jest src/main/utils/aiRuntime/ide/chat/__tests__/protocolRobustness.test.ts .../wave6Interaction.test.ts` | 33 例全绿 |
| Wave 5 单测 | `npx jest .../providerConcurrencyCore.test.ts ...` 等 12 个套件 | 151 例全绿 |
| 会话维护单测 | `npx jest src/main/utils/aiRuntime/ide/session/__tests__/sessionMaintenance.test.ts` | 18 例全绿 |
| 双同名治理回归 | `npx jest .../chatContextCore.test.ts .../chatContextCoreLegacyCases.test.ts` | 2 套件 / 153 用例全绿 |
| 一键门禁 | `node scripts/check-gates.mjs --skip-jest` | typecheck / lint:changed / rules:check 三项通过 |
