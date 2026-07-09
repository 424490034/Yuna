# F39-Edge WebView调试与外部浏览器控制 技术债

## 登记记录

| 编号 | 日期 | 描述 | 影响范围 | 优先级 | 状态 |
|------|------|------|----------|--------|------|
| TD-F39-001 | 2026-06-22 | MCP 工具 `serverId` 字段保留：`listTools()` 返回的 MCP 工具需携带 `serverId`，供 dispatch 层识别工具来源，实现 tabId 自动注入。需确认 `McpTool → AnyAgentTool` 包装路径保留 `serverId`。 | F39 轨道 A 调度层（edgePageAgent.ts initDispatch） | P0 | ✅ 已关闭（通过 AnyAgentTool._serverId 字段 + 双注册路径解决） |
| TD-F39-002 | 2026-06-22 | `page_evaluate` 安全审批：MCP 工具不直接支持 `dangerous`/`forceApproval` 标志。需在 dispatch 层或 MCP 调用前加审批拦截，使 `page_evaluate`（可执行任意代码）走人工审批。 | F39 轨道 A（edgePageAgent.ts / MCP 调用拦截层） | P1 | ✅ 已关闭（McpManager 配置面板 + autoApprove 白名单 + 默认不勾选解决） |
| TD-F39-003 | 2026-06-22 | 系统提示词区分指引：`page_*` 工具用于 WebView 内联调试，chrome-devtools-mcp 工具（`lighthouse_audit`/`take_heapsnapshot`/`evaluate_script` 等）用于外部 Chrome 深度分析。需在 Edge Agent 系统提示词中加入使用场景指引，避免模型混用。 | F39 轨道 A + B（edgeAgent system prompt） | P2 | 📋 待处理 |

## 处理记录

| 编号 | 处理日期 | 处理方式 | 关联子任务 |
|------|----------|----------|------------|
| TD-F39-001 | 2026-06-24 | 修改 AnyAgentTool 增加 _serverId；采用双注册路径（registerExtraEdgeTool + dispatch _serverId 检测）替代 listTools() 自动合并 | F39 |
| TD-F39-002 | 2026-06-24 | page_evaluate 默认不加 autoApprove；McpManager 配置面板提供工具级审批勾选 | F39 |
| TD-F39-003 | — | — | — |

## 技术债生命周期

```
📋 待处理 → 🔄 处理中 → ✅ 已关闭
```