# F39 Edge WebView 调试与外部浏览器控制 — 完成进度

## 文档信息

| 属性 | 值 |
|------|-----|
| 子任务名 | F39-Edge WebView调试与外部浏览器控制 |
| 创建日期 | 2026-06-22 |
| 最后更新 | 2026-06-24（v2.2 纯 MCP + 双注册 + 定制化配置 + page_analyze_load） |
| 状态 | 📋 设计完成 |

## 一、设计文档清单

| 文档 | 版本 | 状态 | 备注 |
|------|------|------|------|
| 产品需求文档 | v2.1 | ✅ 完成 | 纯 MCP + 双注册 + 定制化配置，7 个用户故事 |
| 产品需求文档 | v2.2 | ✅ 完成 | 新增 US-8 + page_analyze_load 功能范围/AC |
| 架构设计文档 | v2.2 | ✅ 完成 | 新增 analyzeLoad 操作 + 数据流/生命周期/autoApprove |
| 接口设计文档 | v2.2 | ✅ 完成 | 新增 1.8 page_analyze_load 接口 + analyzeLoadTimeoutMs 配置 |
| 页面与动效设计文档 | v2.1 | ✅ 完成 | 新增工具列表 + 边界场景（超时/审批） |
| 测试用例文档 | v2.2 | ✅ 完成 | 新增 TC-M15~M17（page_analyze_load 三个用例） |
| 完成进度 | v2.2 | ✅ 完成 | 更新：8 个工具 + devtoolsOperations 8 操作 + 路线图 |

## 二、当前状态

- **总进度**：📋 设计完成（6/6 设计文档已产出）
- **待用户评审门控**：通过后进入开发阶段

## 三、开发任务拆解

### Phase 1：共享 CDP 核心（devtools/）

| # | 任务 | 文件 | 工作量 |
|---|------|------|--------|
| 1.1 | 创建 devtools/types.ts | 1 新文件 | 小 |
| 1.2 | 创建 devtools/cdpClient.ts | 1 新文件 | 小 |
| 1.3 | 创建 devtools/eventBuffers.ts | 1 新文件 | 中 |
| 1.4 | 创建 devtools/WebviewDevtoolsRegistry.ts | 1 新文件 | 中 |
| 1.5 | 创建 devtools/devtoolsOperations.ts（8 个操作：含 analyzeLoad） | 1 新文件 | 中 |

### Phase 2：WebContents 关联打通

| # | 任务 | 文件 | 工作量 |
|---|------|------|--------|
| 2.1 | 修改 edgeIpcTypes.ts 增加 webContentsId + UPDATE 通道 | 1 修改 | 小 |
| 2.2 | 修改 edgeIpcControlHandler.ts 联动 Registry | 1 修改 | 小 |
| 2.3 | 修改 EdgeWebView/index.tsx 暴露 getWebContentsId | 1 修改 | 小 |
| 2.4 | 修改 useEdgePageActionIpc.ts 上报 webContentsId | 1 修改 | 小 |

### Phase 3：MCP Server（标准注册 + 双注册路径）

| # | 任务 | 文件 | 工作量 |
|---|------|------|--------|
| 3.1 | 创建 edgeDevtools/index.ts (createEdgeDevtoolsServer, 8 工具含 page_analyze_load) | 1 新文件 | 中 |
| 3.2 | 修改 defaults.ts 加 BUILTIN_SERVER_DEFS（autoStart:true） | 1 修改 | 小 |
| 3.3 | 修改 seed.ts 加 BUILTIN_SEED | 1 修改 | 小 |
| 3.4 | 修改 types.ts BuiltinId 追加 'builtin.edge-devtools' | 1 修改 | 小 |
| 3.5 | 修改 edgeTools.ts 新增 registerEdgeDevtoolsTools()（双注册路径 A） | 1 修改 | 中 |
| 3.6 | 修改 edgePageAgent.ts initDispatch 检测 _serverId 注入 tabId | 1 修改 | 小 |
| 3.7 | 修改 AnyAgentTool 类型增加 _serverId 字段 | 1 修改 | 小 |
| 3.8 | 修改 McpToolAdapter.ts 桥接注册到 toolAdapter.ts（外部 MCP 工具进入 Edge dispatch） | 1 修改 | 小 |

### Phase 4：McpManager 定制化配置（v2.0 新增）

| # | 任务 | 文件 | 工作量 |
|---|------|------|--------|
| 4.1 | 扩展 BuiltinMcpSettings 增加 EdgeDevtoolsSettings（含 analyzeLoadTimeoutMs） | 1 修改 | 小 |
| 4.2 | 实现 getEdgeDevtoolsSettings() / 配置持久化 | 1 修改 | 小 |
| 4.3 | 修改 BuiltinSettingsModal 新增 Edge 调试配置表单区 | 1 修改 | 中 |
| 4.4 | createEdgeDevtoolsServer 工厂读取配置（autoApprove/sensitiveHeaders/buffers） | 1 修改 | 小 |

### Phase 5：验证

| # | 任务 | 工作量 |
|---|------|--------|
| 5.1 | typecheck + lint 检查 | 小 |
| 5.2 | 按测试用例手动验证（含 TC-C4~C7 配置验证 + 外部 MCP 工具调度验证） | 中 |

### 与原方案对比

| 项目 | 原方案（双层） | 纯 MCP 方案（v2.0 更新） |
|------|-------------|------------------------|
| 新文件数 | ~20 | ~6（devtools/ 5 + edgeDevtools/ 1） |
| 修改文件数 | ~8 | ~12（含 McpManager 配置 + 双注册路径 + autostart/seed 更新） |
| 需维护的工具代码 | 8 个 TypeBox 文件 + 1 个 MCP 文件 | 1 个 MCP 文件 + 1 个注册函数 |
| 核心逻辑文件 | 1 份 devtoolsOperations.ts（8 操作） | 完全一样 |
| 工具总数 | 7 | **8**（+ page_analyze_load） |
| McpManager 定制 | 无 | ✅ Edge 调试专用配置面板 |
| 审批控制 | 无 | ✅ 工具级 autoApprove 可配置 |

## 四、实施路线图

```
Day 1-2: Phase 1 (CDP 核心 — types/cdpClient/eventBuffers/Registry/operations)
Day 2-3: Phase 2 (WebContents 关联 — IPC 扩展/EdgeWebView/useEdgePageActionIpc)
Day 4:   Phase 3a (MCP Server — createEdgeDevtoolsServer + 标准注册 + seed/types)
Day 4-5: Phase 3b (双注册路径 — edgeTools.ts + edgePageAgent dispatch + AnyAgentTool._serverId)
Day 5:   Phase 3c (McpToolAdapter 桥接到 toolAdapter)
Day 5-6: Phase 4 (McpManager定制 — BuiltinSettings扩展 + 配置表单UI + analyzeLoadTimeoutMs)
Day 6:   Phase 5 (page_analyze_load — devtoolsOperations.analyzeLoad + MCP Server 注册 + 审批配置)
Day 6-7: Phase 6 (验证)
```

## 五、技术债影响分析

### 技术债影响分析 — 2026-06-22

- **已扫描技术债**：F9-CDP页面增强 的 3 项
- **影响本期开发的**：无（F9 与 F39 技术路线不同）
- **结论**：可启动

## 六、设计评审记录

### 验收记录
- **子任务**：F39-Edge WebView调试与外部浏览器控制
- **验收日期**：2026-06-22
- **功能验收**：✅ 通过（二轮验收，全部问题已修复）
- **集成验收**：不适用（设计阶段）
- **遗留问题**：
  - TD-F39-001 — MCP 工具 serverId 字段保留（开发时确认）
  - TD-F39-002 — page_evaluate MCP 层审批拦截（开发时实现）
  - TD-F39-003 — 提示词中区分 `page_*` 与 chrome-devtools-mcp 工具
- **修复清单**：
  - P1 🔴 轨道 B 命名 — 架构 6.2 已修正
  - P2 🟡 tabId 注入范围 — 架构 3.6 已补充说明
  - P3 🟡 跨文档轨道 B 一致性 — 架构/测试 已统一
  - P4 🟡 FPS AC 对齐 — 接口 1.5 + PRD AC 已对齐
  - S1 💡 responseBody 编码 — 接口 1.2 已补充说明
  - S2 💡 querySelector depth — 架构 3.4 已完善签名
  - S3 💡 emulateDevice 优先级 — 架构 3.4 已完善签名
- **签字**：
  - 架构师：Claude Code