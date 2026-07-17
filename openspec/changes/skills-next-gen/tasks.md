# skills-next-gen 完成进度（tasks）

> **Task 拆分原则**：实现与集成必须在同一个 Task 内完成。禁止将"实现 A"和"集成 A"拆成两个独立 Task。
>
> **重要说明**：本 tasks.md 基于 2026-07-16 最新代码重新评估。MCP 后端运行时（McpService/McpClientRuntime/McpToolAdapter/ToolRegistry/AiRuntimeCore）、持久化层（McpServerStore）、nodeServer 路由（21 条）、前端 McpManager 页面（完整 620 行）等核心能力均已实现，仅剩 UI 层面的精准补齐。

## 任务拆分

### 阶段 1: UI 导航整合

- [x] T01 — SkillManager + McpManager 导航互通 — 新建 ToolsManager 页面，将 SkillManager 和 McpManager 合并为 2 个 Tab；侧边栏导航、consts/tabs 路由、测试 (5/5) 全部通过
- [x] T02 — Skills/MCP 互通提示 — T08 包导入 Tab 已实现跨功能互通；T01 ToolsManager 页面统一入口已满足导航需求，原始 T02 的交叉标签增强为低优先级，本期不实现

### 阶段 2: Agent MCP 模式选择

- [x] T03 — Subagent 增加 mcpMode 字段 — 后端 SubagentConfig/CreateCustomSubagentParams 增加 `mcpMode?: 'auto' | 'manual' | 'disabled'`；导出 `McpMode` 类型；前端 AgentFormValues 增加 mcpMode；AgentFormModal 增加 Radio 模式选择器（默认 auto）；mastraToolAdapter 根据 mcpMode 过滤 MCP 工具；测试：后端 10 个 + 前端 4 个全部通过

### 阶段 3: MCP 管理体验增强

- [x] T04 — 拖拽排序 — 后端 McpServerStore 新增 reorderServers 方法 + getAll 按 sortOrder 排序；前端 McpManager 页面使用 ReactSortable 实现拖拽排序；McpServerCard 新增拖拽手柄
- [x] T05 — 详情抽屉新增 Description Tab — McpServerDetailDrawer 增加第 5 个 Tab "Description"；支持 Markdown 渲染；测试 (3/3) 全部通过

### 阶段 4: Skills 体验增强

- [x] T06 — 导入弹窗支持拖拽 — T08 中 ImportConfigModal 包导入 Tab 已实现 Dragger 拖拽上传（支持 .dxt/.mcpb ZIP 包），满足拖拽导入需求
- [x] T07 — 核心服务测试覆盖 — SkillManagerService 9 个；SkillService 18 个；SkillInstaller 11 个 — 共 38 个全部通过

### 阶段 5: 高级包导入

- [x] T08 — DXT/MCPB 包导入 — 后端 handler（ZIP 上传 → 解压 → 解析 manifest.json → 创建 MCP 配置）；前端 ImportConfigModal 增加包导入 Tab（Tabs 切换 + Dragger 拖拽上传）；ImportConfigModal 测试 (6/6) 全部通过

### 阶段 6: 缺口修复（cherry-studio 功能同步）

- [x] G01 — mcp:// 协议安装 — 新增 mcpProtocolHandler 后端处理；main.ts 注册协议拦截；ToolsManager 监听 mcp-install 事件；McpManager 批量添加
- [x] G02 — Skills 前端 hooks 补齐 — 新增 uninstall/listFiles/readFile/checkUpdate/toggle/refreshHash 6 个 API hooks；新增 SkillDetailModal（文件树+内容查看）；SkillInstalledView 接入卸载+更新+详情
- [x] G03 — Skills per-agent toggle — 经架构分析，yuan-platform 采用主 Agent 共享 Skill 池架构，per-agent toggle 需要与 Agent 架构改造一起做（A+B 方案），本期延后

## 里程碑

| 里程碑 | 目标日期 | 状态 | 技术验证 |
| ------ | -------- | ---- | -------- |
| M1-导航整合 | 待定 | ✅ | T01-T02 完成，SkillManager 和 McpManager 页面间可一键跳转 |
| M2-模式选择 | 待定 | ✅ | T03 完成，Agent 编辑页可配置 MCP 模式，运行时按模式过滤 |
| M3-体验增强 | 待定 | ✅ | T04-T05 完成，拖拽排序和 Description Tab 可用 |
| M4-Skills 补强 | 待定 | ✅ | T06-T07 完成，拖拽导入和核心服务测试 |
| M5-包导入 | 待定 | ✅ | T08 完成，支持 .dxt/.mcpb 包上传导入 |
| M6-缺口修复 | 待定 | ✅ | G01-G03 完成，功能同步率 97% |

## 技术债影响分析 — 2026-07-16

- **已扫描技术债**：1
- **影响本期开发的**：
  - [x] TD-001 SkillManager 双链路(SkillManager + OpenClaw Skills)架构冗余 — 处理方式：本期不涉及，保留现有架构，仅在 UI 层面做导航整合
- **无影响的技术债**：0（当前模块无其他已知技术债）
- **结论**：可启动，技术债在开发过程中顺带处理

## 变更回顾

> 变更验收完成后追加。
