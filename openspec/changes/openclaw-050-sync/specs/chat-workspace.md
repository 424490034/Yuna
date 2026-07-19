# Delta Spec: chat-workspace - Chat 工作区

## 一、Workspace 解析权威性

### Requirement: 解析优先级

Workspace 解析必须遵循优先级：已绑定会话 cwd > 全局 workspace > 默认 `~/.openclaw/workspace`。

**验收场景**：

- **Given** 会话已绑定 ACP cwd（`/path/to/project`）
- **When** 加载该会话
- **Then** `resolveEffectiveWorkspace` 返回 `/path/to/project`

- **Given** 新建会话，全局 workspace 设置为 `/global/workspace`
- **When** 加载该会话
- **Then** `resolveEffectiveWorkspace` 返回 `/global/workspace`

- **Given** 历史会话无 cwd，全局 workspace 未设置
- **When** 加载该会话
- **Then** `resolveEffectiveWorkspace` 返回默认 `~/.openclaw/workspace`

### Requirement: ACP cwd 为已绑定会话权威

ACP 子进程的 cwd 必须为已绑定会话的权威 workspace，不可被全局 workspace 覆盖。

**验收场景**：

- **Given** 已绑定会话 cwd 为 `/project-a`
- **When** 全局 workspace 切换为 `/project-b`
- **Then** 已绑定会话仍使用 `/project-a`，不受全局切换影响

- **Given** ACP prompt 发送
- **When** 携带 cwd 参数
- **Then** cwd 为 `resolveEffectiveWorkspace` 返回的权威路径

## 二、Workspace UI

### Requirement: 文件树浏览

Workspace 浏览器必须使用 `react-arborist` 渲染文件树，支持展开/折叠、文件预览。

**验收场景**：

- **Given** 用户打开 ArtifactPanel 的 Workspace 标签
- **When** 加载 workspace 文件树
- **Then** `WorkspaceBrowserBody.tsx` 渲染 `react-arborist` 树形结构

- **Given** 文件树加载完成
- **When** 用户点击文件
- **Then** 在预览区显示文件内容（调用 `FilePreviewBody`）

### Requirement: 会话按 workspace 分组

Sidebar 必须按 workspace 分组显示会话，相同 workspace 的会话归入同一桶。

**验收场景**：

- **Given** 多个会话属于同一 workspace `/project-a`
- **When** Sidebar 渲染会话列表
- **Then** 这些会话归入 `/project-a` 分组下

- **Given** 会话属于不同 workspace
- **When** Sidebar 渲染会话列表
- **Then** 按 workspace 分组显示，组间有视觉分隔

### Requirement: Workspace 选择器

ChatToolbar 必须显示当前 workspace 选择器，用户可切换全局 workspace。

**验收场景**：

- **Given** 新建会话
- **When** 渲染 ChatToolbar
- **Then** 显示当前 workspace 路径，用户可点击切换

- **Given** 用户切换全局 workspace
- **When** 新建会话
- **Then** 新会话使用切换后的 workspace

## 三、Workspace 设置

### Requirement: 设置存储

Settings store 必须存储 workspace 设置（`currentWorkspace`、`recentWorkspaces`）。

**验收场景**：

- **Given** 用户切换 workspace
- **When** 切换完成
- **Then** `settings.workspace.current` 更新为新 workspace

- **Given** 用户使用多个 workspace
- **When** 切换 workspace
- **Then** 旧 workspace 加入 `settings.workspace.recent`，最多保留 10 个

### Requirement: 默认 workspace

未配置 workspace 时，使用默认 `~/.openclaw/workspace`。

**验收场景**：

- **Given** 首次启动，未配置 workspace
- **When** 加载 workspace 设置
- **Then** `currentWorkspace` 为 `~/.openclaw/workspace`

## 四、与 YuanX 上下文正交共存

### Requirement: 正交共存

ACP workspace 权威性与 yuan-platform 的 `YUANX_BEGIN/YUANX_END` 上下文注入必须正交共存，互不干预。

**验收场景**：

- **Given** ACP 会话加载
- **When** `resolveEffectiveWorkspace` 解析 cwd
- **Then** 仅影响 ACP 子进程的 cwd，不干预 `YUANX_BEGIN/YUANX_END` 注入

- **Given** workspace 引导文件（`AGENTS.md`）加载
- **When** `resolveAllWorkspaceDirs` 运行
- **Then** `mergeYuanXSection` 正常注入 `YUANX_BEGIN/YUANX_END`，不受 ACP cwd 影响

- **Given** `resolveEffectiveWorkspace` 和 `resolveAllWorkspaceDirs` 同时运行
- **When** 会话加载
- **Then** 两者独立运行，互不调用，结果不冲突

## 五、会话标题

### Requirement: 去除 workspace 前缀

自动生成的会话标题必须去除 `[Working directory: ...]` 前缀。

**验收场景**：

- **Given** 会话标题为 `[Working directory: /project-a] 实现登录功能`
- **When** 自动标题生成
- **Then** 标题变为 `实现登录功能`，无前缀
