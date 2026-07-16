# skills-next-gen 完成进度（tasks）

> **Task 拆分原则**：实现与集成必须在同一个 Task 内完成。禁止将"实现 A"和"集成 A"拆成两个独立 Task。
>
> **重要说明**：本 tasks.md 基于 2026-07-16 最新代码重新评估。MCP 后端运行时（McpService/McpClientRuntime/McpToolAdapter/ToolRegistry/AiRuntimeCore）、持久化层（McpServerStore）、nodeServer 路由（21 条）、前端 McpManager 页面（完整 620 行）等核心能力均已实现，仅剩 6 项 UI 层面的精准补齐。

## 任务拆分

### 阶段 1: UI 导航整合

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T01 | SkillManager + McpManager 导航互通 | 📋 待开始 | 在 SkillManager 页面顶部增加"MCP 工具"快捷入口卡片；在 McpManager 页面顶部增加"Skills 文档"快捷入口卡片；优化侧边栏导航分组（将两个 Tab 归入同一组） |
| T02 | Skills/MCP 互通提示 | 📋 待开始 | 在 SkillManager 已安装列表中对"使用 MCP 工具"的 Skill 增加 MCP 标签和跳转链接；在 McpManager 中展示关联的 SKILL.md 文档 |

### 阶段 2: Agent MCP 模式选择

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T03 | Subagent 增加 mcpMode 字段 | 📋 待开始 | 后端 SubagentConfig/CreateCustomSubagentParams 增加 `mcpMode?: 'auto' \| 'manual' \| 'disabled'`；前端 AgentFormModal 增加 MCP 模式选择器；prepareRuntime 根据 mcpMode 决定 MCP 工具可见性 |

### 阶段 3: MCP 管理体验增强

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T04 | 拖拽排序 | 📋 待开始 | 后端 McpServerStore 已存 `sortOrder` 字段，需新增 `updateSortOrder` API；前端 McpManager 页面增加拖拽排序（使用 `@dnd-kit` 或 antd 内置拖拽）；列表渲染按 `sortOrder` 排序 |
| T05 | 详情抽屉新增 Description Tab | 📋 待开始 | McpServerDetailDrawer 增加第 5 个 Tab "Description"；展示 MCP Server 的描述信息（从配置的 `description` 字段或运行时 `getVersion()` 获取）；支持 Markdown 渲染 |

### 阶段 4: Skills 体验增强

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T06 | 导入弹窗支持拖拽 | 📋 待开始 | ImportConfigModal（或新建 ImportSkillModal）增加拖拽区域（Dropzone），支持拖拽 ZIP/目录到弹窗进行安装；参考 SkillService.install 的 zip/directory 源 |
| T07 | 核心服务测试覆盖 | 📋 待开始 | 为 SkillManagerService、SkillService、SkillInstaller、skillLoader 编写单元测试；覆盖安装/卸载/列表/偏好/继承开关等核心路径 |

### 阶段 5: 高级包导入

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T08 | DXT/MCPB 包导入 | 📋 待开始 | 后端新增 `mcpImportPackage` handler（ZIP 上传 → 解压 → 解析 manifest.json → 创建 MCP 配置）；前端 ImportConfigModal 增加文件上传区域（支持 .dxt/.mcpb 格式）；安装 npminstall 等依赖 |

## 里程碑

| 里程碑 | 目标日期 | 状态 | 技术验证 |
| ------ | -------- | ---- | -------- |
| M1-导航整合 | 待定 | 📋 | T01-T02 完成，SkillManager 和 McpManager 页面间可一键跳转 |
| M2-模式选择 | 待定 | 📋 | T03 完成，Agent 编辑页可配置 MCP 模式，运行时按模式过滤 |
| M3-体验增强 | 待定 | 📋 | T04-T05 完成，拖拽排序和 Description Tab 可用 |
| M4-Skills 补强 | 待定 | 📋 | T06-T07 完成，拖拽导入和核心服务测试 |
| M5-包导入 | 待定 | 📋 | T08 完成，支持 .dxt/.mcpb 包上传导入 |

## 技术债影响分析 — 2026-07-16

- **已扫描技术债**：1
- **影响本期开发的**：
  - [ ] TD-001 SkillManager 双链路(SkillManager + OpenClaw Skills)架构冗余 — 处理方式：本期不涉及，保留现有架构，仅在 UI 层面做导航整合
- **无影响的技术债**：0（当前模块无其他已知技术债）
- **结论**：可启动，技术债在开发过程中顺带处理

## 变更回顾

> 变更验收完成后追加。
