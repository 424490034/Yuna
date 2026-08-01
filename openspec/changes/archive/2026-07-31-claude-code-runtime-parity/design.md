## Context

本变更是 `claude-code-runtime-parity`，聚焦补齐 `runtimes/claudeCode/` 的 23 项真实缺失功能。

### 版权约束（学习 + 改写模式）

参考实现采用 AGPLv3 + 附加条款。本变更采用**学习 + 改写**模式：
- **可以查看**参考项目的实现逻辑、数据结构、算法流程
- **改写为通用、可公开的表达**：不直接复制注释、命名约定、项目标识
- 功能行为保持一致，但代码独立书写
- 遵循开源脱敏规则：禁止"同步自"、"移植自"、"对齐"等涉及来源的表述

### 当前状态

vite 分支上 `runtimes/claudeCode/` 已有功能性骨架：
- 16 个测试文件，覆盖核心模块
- 已实现：消息收发、流式处理、工具调用、多模态、认证、错误处理、会话管理、预热
- 缺失：配置丰富度（PromptBuilder/双层签名/Key轮转）、流式完整性（MCP结果/任务事件/providerMetadata）、运行时健壮性（附件路由/视觉检测/会话级策略）

## Goals / Non-Goals

**Goals:**
1. 补齐 3 项 CRITICAL（PromptBuilder、ConnectionConfig 双层签名、API Key 轮转）
2. 补齐 6 项 HIGH（凭证指纹、MCP结果标准化、附件路由、视觉检测、任务事件、连接pinning）
3. 补齐 9 项 MEDIUM + 5 项 LOW
4. 所有代码净室实现，不侵犯参考实现版权

**Non-Goals:**
1. 不重构现有架构（回调模式、chunk 类型等保持不变）
2. 不涉及 openclaw（独立系统）
3. 不涉及核心层 chunk 类型迁移
4. 不引入外部 provider-registry 依赖

## Decisions

### Decision 1: PromptBuilder 采用分层组合 + 接口驱动

净室设计分层组合架构：
- **角色层**：从 agent 配置读取 instructions/systemPrompt
- **工作区层**：注入 cwd 工作区信息
- **运行时层**：注入运行时工具路径（Node/bun/uv）和安装策略
- **语言层**：基于 UI 语言注入响应语言指令
- **安全层**：频道安全提示（条件注入）

不复制参考实现的 BuiltinAgentProvisioner/PromptBuilder 类结构，而是设计本地接口。

### Decision 2: ConnectionConfig 双层签名使用 JSON 稳定序列化

- **rebuildSignature**：对 cwd/model/route/skills/mcp/env 计算 SHA-256 签名
- **liveSignature**：对 permissionMode/disabledTools/mcps 计算 SHA-256 签名
- 变更检测：rebuildSignature 变化 → 需要重连；liveSignature 变化 → 可热更新

### Decision 3: API Key 轮转使用 round-robin + 会话亲和

- 多 Key 提供者按 round-robin 轮转
- 同一会话的后续请求优先使用上次的 Key（会话亲和）
- Key 失败时自动切换到下一个

### Decision 4: MCP 工具结果标准化使用统一适配器

设计统一的 `normalizeToolResult` 适配器，处理：
- `tool_result`：标准工具结果
- `mcp_tool_result`：MCP 工具结果（含非文本内容规范化）
- `web_search_tool_result`：Web 搜索结果

### Decision 5: 附件路由复用现有 attachmentRouter

项目已有 `aiRuntime/core/attachmentRouter.ts`，复用其能力处理：
- fileEntryId → 文件条目解析
- OCR 降级（非视觉模型）
- 外部文件路径附加

## Risks / Trade-offs

### [风险] 净室实现的功能行为偏差
**缓解**：基于对比报告的功能描述实现，每个功能点编写单元测试验证行为

### [风险] PromptBuilder 替换硬编码 prompt 可能影响现有行为
**缓解**：保留现有硬编码 prompt 作为 fallback，PromptBuilder 作为增强层

### [风险] ConnectionConfig 双层签名变更检测误判
**缓解**：编写完整的签名计算测试，覆盖各种配置变更场景

### [权衡] 会话级 ToolPolicySnapshot 增加内存开销
**说明**：按 sessionId 管理多快照会增加内存，但支持并发会话独立策略。使用 WeakMap 或 LRU 淘汰管理

## Migration Plan

### Wave 1：CRITICAL（C1-C3）
1. C2 ConnectionConfig 双层签名（C1/C3 的前置）
2. C3 API Key 轮转
3. C1 PromptBuilder
4. 每项配套单元测试

### Wave 2：HIGH（H1-H6）
1. H1 凭证指纹集成（依赖 C2）
2. H6 连接 pinning（依赖 C2）
3. H5 任务事件完整处理
4. H2 MCP 工具结果标准化
5. H3 附件路由
6. H4 模型视觉能力检测

### Wave 3：MEDIUM（M1-M9）
按依赖顺序实施

### Wave 4：LOW（L1-L5）
按需补齐
