---
pulse_change: skills-next-gen
role: technical-design
canonical_spec: openspec
archived-with: 2026-07-17-skills-next-gen
status: final
---

# skills-next-gen — 架构设计（design）

> 基于最新代码重新评估，2026-07-16

## 一、当前状态总结

### 已完成架构（无需改动）

```
┌─ 渲染进程 ──────────────────────────────────────────────────┐
│  McpManager 页面（完整）                                    │
│    ├── 列表页：搜索/过滤/Tab分区(用户/内置)                  │
│    ├── McpServerCard：状态指示/连接/信任/编辑/删除/重启/配置 │
│    ├── McpServerFormModal：添加/编辑(stdio/SSE/HTTP)         │
│    ├── McpServerDetailDrawer：4 Tab(工具/资源/提示模板/日志)  │
│    ├── McpToolTable：工具表格(启用/自动批准/展开Schema)      │
│    ├── McpMarketModal：npm搜索+外部市场聚合                  │
│    ├── BuiltinSettingsModal：内置 Server 全局配置             │
│    ├── ImportConfigModal：JSON 导入                          │
│    └── TrustConfirmModal：stdio 信任确认                     │
│                                                              │
│  AgentManager 页面（已集成 MCP）                             │
│    └── AgentFormModal: MCP 服务器选择器                      │
│                                                              │
│  SkillManager 页面（独立，未集成 MCP）                       │
│    └── 仅管理 SKILL.md 文档                                  │
└──────────────────────────────────────────────────────────────┘
        │ 21 条 nodeServer 路由
┌───────▼──────────────────────────────────────────────────────┐
│  主进程 MCP 运行时（完整）                                    │
│  ├── McpService (CRUD/连接/断开/重启/信任/重试/关闭)         │
│  ├── McpClientRuntime (Client管理/4种传输/通知/OAuth/重连)   │
│  ├── McpToolAdapter (syncMcpToolsToRegistry reconcile)       │
│  ├── ToolRegistry (register/getTools/selectActive/callTool)  │
│  ├── McpServerStore (SQLite 持久化)                          │
│  ├── builtins/ (9 个内置 MCP Server)                         │
│  ├── transport/ (stdio/SSE/StreamableHTTP/InMemory)          │
│  └── oauth/ (OAuth 授权流程)                                 │
│                                                              │
│  AI Runtime 集成（完整）                                      │
│  ├── prepareRuntime() → syncMcpToolsToRegistry()             │
│  ├── AiRuntimeCore.streamChat() → ToolLoopAgent              │
│  ├── createToolAdapter() → ToolSet                           │
│  ├── applyDeferExposition() (延迟工具系统)                   │
│  └── ToolPolicySnapshot (工具审批机制)                       │
└──────────────────────────────────────────────────────────────┘
```

### 真实剩余差距

| # | 差距 | 影响范围 | 工作量 | 对应 Task | 模块 |
|---|------|---------|--------|-----------|------|
| 1 | SkillManager 与 McpManager 导航未互通 | 前端 UI | 小 | T01 | MCP |
| 2 | Skills/MCP 工具 UI 未打通 | 前端 UI | 小 | T02 | MCP |
| 3 | Agent 缺少 MCP 模式 (auto/manual/disabled) | 前端+后端 | 小 | T03 | MCP |
| 4 | 拖拽排序（sortOrder 字段已存，缺 UI） | 前端 UI | 小 | T04 | MCP |
| 5 | 详情页缺少 Description Tab | 前端 UI | 小 | T05 | MCP |
| 6 | 导入弹窗支持拖拽 ZIP/目录 | 前端 UI | 小 | T06 | Skills |
| 7 | 核心服务缺少测试覆盖 | 测试 | 小 | T07 | Skills |
| 8 | 缺少 DXT/MCPB 包导入 | 后端+前端 | 中 | T08 | MCP |

## 五、实现方案

### 5.1 UI 导航整合（T01+T02）

**目标**：创建一个新的合并页面 `ToolsManager`，将 SkillManager 和 McpManager 作为两个 Tab 集成。

**具体实现**：

1. **新建 `src/renderer/src/features/ai/pages/ToolsManager/` 目录**：
   - `index.tsx` — 主页面，使用 antd `Tabs` 组件切换 Skills 和 MCP
   - 每个 Tab 渲染对应的现有组件（`SkillManagerPage` / `McpManagerPage`）
   - 页面顶部保留各自原有的 Header 操作按钮

2. **侧边栏整合**：
   - `tabs.ts` 中保留 `ToolsManager` 作为新的 `AiKeys`，移除 `SkillManager` 和 `McpManager` 的独立条目
   - `AiSettingTabOptions` 中用一个入口替代原来的两个
   - 图标：使用 `Api` 或 `Magic` 图标，或合并图标

3. **页面结构**：
   ```tsx
   <ToolsManagerPage>
     <Tabs>
       <TabPane key="skills" label="Skills">
         <SkillManagerContent />  // 复用 SkillManager 内部逻辑
       </TabPane>
       <TabPane key="mcp" label="MCP">
         <McpManagerContent />   // 复用 McpManager 内部逻辑
       </TabPane>
     </Tabs>
   </ToolsManagerPage>
   ```

4. **互通提示**：
   - Skill 卡片中如果关联了 MCP 工具，显示 MCP 标签
   - MCP 服务器卡片中显示关联的 SKILL.md 文档数

### 5.2 Description Tab（T05）

**目标**：在 McpServerDetailDrawer 中增加第 5 个 Tab "Description"，展示服务器描述/README。

**具体实现**：

1. **扩展 McpServerDetailDrawer**：
   - Tab items 增加 `{ key: 'description', label: 'Description' }`
   - 新增 `McpDescriptionSection` 组件
   - 数据来源：先尝试从运行时获取 `description` 字段，如果为空则从 npm registry 获取 README

2. **McpDescriptionSection 组件**：
   - 从 `server.searchKey` 或 `server.name` 查询 npm 包信息
   - 使用 `react-markdown` 渲染 README
   - 支持 loading/empty/error 状态

3. **后端支持**：
   - 新增 `mcpGetDescription` handler（或复用现有 `mcpListTools` 返回的元数据）
   - 从 npm registry 获取包 README

### 5.3 DXT/MCPB 包导入（T08）

**目标**：ImportConfigModal 增加对 DXT/MCPB 包格式的支持。

**具体实现**：

1. **后端 nodeServer handler**：
   - 新增 `mcpImportPackage` 路由
   - 接收 ZIP 文件 buffer 和文件名
   - 解压到临时目录，解析 `manifest.json`
   - 校验 manifest 必填字段（name/version/command/args）
   - 最终安装到 `mcpDir/server-{name}/` 目录
   - 使用内置 node（`resources/bin/win32-x64/node.exe`）执行解压和安装

2. **前端 ImportConfigModal 扩展**：
   - 增加文件上传区域（支持 .dxt/.mcpb 格式）
   - 支持拖拽（Dropzone）和按钮选择
   - 安装进度展示
   - 错误处理

3. **安全措施**：
   - zip-slip 防护：解压前检查所有条目路径
   - 命令注入防护：校验 command/args
   - 环境变量黑名单：拒绝危险变量

### 5.4 拖拽排序（T04）

**目标**：McpManager 页面增加拖拽排序功能。

**具体实现**：
1. 后端新增 `mcpUpdateSortOrder` handler，接收 `{ serverId, sortOrder }` 或批量 `{ orderedIds: string[] }`
2. 前端使用 `@dnd-kit/core` + `@dnd-kit/sortable` 实现拖拽
3. McpServerCard 列表改为 Sortable 容器
4. 排序完成后调用 API 持久化排序

### 5.5 Agent MCP 模式选择（T03）

**目标**：Subagent 增加 `mcpMode` 字段，AgentFormModal 增加模式选择器。

**具体实现**：
1. 后端 `SubagentConfig` 增加 `mcpMode?: 'auto' | 'manual' | 'disabled'`
2. 前端 AgentFormModal 增加 Select 选择器
3. prepareRuntime 根据 mcpMode 决定 MCP 工具是否注入

### 5.6 导入弹窗拖拽（T06）

**目标**：ImportConfigModal 增加拖拽支持。

**具体实现**：
1. 使用 antd `Upload.Dragger` 组件
2. 支持拖拽 ZIP/目录
3. 安装进度队列展示

### 5.7 核心服务测试（T07）

**目标**：为 SkillManagerService/SkillService/SkillInstaller/skillLoader 编写单元测试。

**具体实现**：
1. 使用 Vitest 测试框架
2. 测试核心路径：安装/卸载/列表/偏好/继承开关
3. Mock 文件系统和 SQLite 存储

## 二、关键架构决策

### 决策 1: SkillManager + McpManager 整合策略

**不合并两个页面，而是重构 SkillManager 入口**

保持两个独立页面，但在 SkillManager 顶部增加 `MCP 工具` 快捷入口，以及在 McpManager 顶部增加 `Skills 文档` 快捷入口。同时优化侧边栏导航，将两个页面归入同一分组。

### 决策 2: MCP 模式选择

在 Subagent 配置中增加 `mcpMode` 字段：

```typescript
type McpMode = 'auto' | 'manual' | 'disabled';
// auto: 自动使用所有活跃 MCP 服务器
// manual: 仅使用 mcpServers 列表指定的服务器
// disabled: 禁用所有 MCP 工具
```

### 决策 3: 拖拽排序

扩展 McpServerStore 支持 `sortOrder` 字段，前端使用 `@dnd-kit` 或 antd Table 的拖拽能力。

### 决策 4: Description Tab

在 McpServerDetailDrawer 中新增 Description Tab，通过 McpServer 配置的 `description` 字段或运行时的 `getVersion()` 获取 README。

### 决策 5: DXT/MCPB 包导入

参考 cherry-studio 的 McpPackageService，在 ImportConfigModal 中增加 ZIP 包上传支持，解析 manifest.json 并创建 MCP 服务器配置。

## 三、非目标

1. **不合并 SkillManager 和 McpManager 代码** — 保持独立页面，仅做导航整合
2. **不改动 MCP 后端运行时** — 后端已完整，无需修改
3. **不改动 AiRuntimeCore** — 集成已完整，无需修改
4. **不改动内置 MCP Server** — 9 个内置 server 已完善
5. **不实现 MCP Skills Server** — Agent 自主管理 Skill 为大型功能，本期不纳入
6. **不改动 Skills 后端核心服务** — SkillService/SkillManagerService/skillLoader 已完整，仅新增测试

## 四、Skills 系统评估

### 已完成架构（无需改动）

```
┌─ 渲染进程 ──────────────────────────────────────────────────┐
│  SkillManager 页面（完整，11 个组件）                        │
│    ├── 主页面：双 Tab（我的 Skills / 发现）+ 继承开关         │
│    ├── SkillInstalledView：分区展示（内置/预装/自装）         │
│    ├── SkillMarketView：三源并发搜索，卡片网格                │
│    ├── InstalledSkillCard：启用开关/更新/配置/卸载/打开目录   │
│    ├── SkillCard：市场卡片（名称/作者/描述/版本/下载量）      │
│    ├── SkillDetailModal：详情弹窗（名称/作者/版本/描述）      │
│    ├── SkillConfigModal：API Key/环境变量配置                 │
│    ├── SkillSearchBar：搜索输入组件                           │
│    └── InstallFromUrlModal：GitHub URL 安装                   │
│                                                              │
│  AgentManager 页面（已集成 Skills）                           │
│    └── AgentFormModal: 工具白名单选择器                       │
└──────────────────────────────────────────────────────────────┘
        │ 11 条 nodeServer 路由
┌───────▼──────────────────────────────────────────────────────┐
│  主进程 Skills 运行时（完整）                                  │
│  ├── SkillManagerService (列表/继承/偏好)                     │
│  ├── SkillService (安装/卸载/文件读写/更新/切换)              │
│  ├── SkillInstaller (git clone/目录复制/哈希/安全删除)        │
│  ├── skillLoader (多源加载/去重合并/偏好覆盖)                 │
│  ├── SkillMetadataParser (YAML frontmatter 解析)              │
│  ├── SkillManagerStore (SQLite: 偏好/继承开关)                │
│  ├── SkillStore (SQLite: 技能主表)                            │
│  └── SkillAgentStore (SQLite: Agent 关联表)                   │
│                                                              │
│  AI Runtime 集成（完整）                                      │
│  └── promptAssembler → prepareRuntime → skillLoader         │
│       → buildSkillsPromptFragment                             │
└──────────────────────────────────────────────────────────────┘
```

### Skills 系统剩余差距

| # | 差距 | 说明 | 工作量 |
|---|------|------|--------|
| S1 | 导入弹窗不支持拖拽 | 仅按钮选择，无拖拽 ZIP/目录 | 小 |
| S2 | 缺少测试覆盖 | 核心服务无单元测试 | 小 |
| S3 | MCP Skills Server 未实现 | Agent 自主管理 Skill（本期不纳入） | 大 |
