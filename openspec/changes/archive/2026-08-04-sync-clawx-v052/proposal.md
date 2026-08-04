## Why

ClawX 从 v0.5.1 升级到 v0.5.2 包含了 OpenClaw 2026.7.1 运行时适配的重大更新，涉及内存搜索、插件安装、升级快照、Web 浏览器、ACP 聊天等多个模块的改进。yuan-platform 的 openclaw 文件夹需要同步这些改动以保持与 ClawX v0.5.2 的功能一致，避免因版本差异导致的功能缺失或行为异常。

## What Changes

### 后端（src/main/utils/openclaw/）

- **openclaw-upgrade-snapshot.ts**（新增）— 添加 OpenClaw 2026.7.1 升级前快照备份工具，在 Gateway 首次启动前备份配置/数据库/认证文件，支持创建和清理
- **openclaw-memory-search.ts**（修改）— 从禁用语义搜索改为启用 FTS-only 模式，当无 OpenAI embedding key 时使用 OpenClaw 的内置关键词搜索提供者
- **openclaw-auth.ts**（修改）— 适配 OpenClaw 2026.7.1 认证变更
- **plugin-install-index.ts**（修改）— SQLite 数据库路径从根目录移至 state/ 子目录（OpenClaw 2026.7.1 变更），新增 removePluginInstallRecordsFromSqlite 功能
- **plugin-install.ts**（修改）— 重大重构：添加 OpenClaw peer 链接修复、path-based 安装记录、WeCom channelConfigs 兼容性描述、NPM 元数据恢复、安全删除（safeRmSync）
- **safe-fs.ts**（新增）— 安全递归删除工具，不跟随 NTFS 目录交接点/符号链接，防止删除插件时误删 OpenClaw 运行时
- **store.ts**（修改）— 新增 memorySearchFtsMigrationVersion 配置字段
- **config-sync.ts**（修改）— 批量同步配置适配 OpenClaw 2026.7.1
- **manager.ts**（修改）— Gateway 管理器变更
- **process-policy.ts**（修改）— 进程策略新增
- **startup-recovery.ts**（修改）— 启动恢复逻辑变更
- **acp-chat-service.ts**（修改）— ACP 聊天服务变更
- **cron-api.ts**（修改）— 定时任务 API 变更
- **web-browser-api.ts**（修改）— Web 浏览器 API 简化
- **provider-runtime-sync.ts**（修改）— 提供者运行时同步变更
- **browser-oauth.ts**（修改）— 浏览器 OAuth 变更
- **web-browser-policy.ts**（修改）— Web 浏览器策略变更
- **web-browser-session.ts**（修改）— Web 浏览器会话简化

### 共享层（src/main/utils/openclaw/shared/）

- **session-title.ts**（修改）— 新增 SessionTitleSource 类型和 getSessionDisplayTitle 工具函数
- **host-api/contract.ts**（修改）— 简化 webBrowser 合约，移除 clearCookies/clearSiteData，统一为 openExternal
- **sidebar-layout.ts**（修改）— 新增 MAC_TRAFFIC_LIGHT_SAFE_INSET 常量
- **web-browser.ts**（修改）— 简化，仅保留 normalizeWebBrowserHtmlFileUrl

### 构建脚本

- **bundle-openclaw.mjs**（修改）— 更新 PTY 补丁目标文件（subagent-registry/reply/pi-embedded → supervisor/bash-tools），补丁异常时抛出错误而非跳过

### 前端（src/renderer/src/features/openclaw/）

- **AcpToolCallsGroup.tsx**（新增）— ACP 工具调用折叠分组组件，在 turn 完成后将工具调用折叠为摘要
- **BrowserLink.tsx**（新增）— 浏览器链接组件，用于在文件预览中打开链接
- **cron-session-history.ts**（新增）— 定时任务会话历史记录
- **local-html-browser.ts**（新增）— 本地 HTML 浏览器工具
- **HtmlPreview.tsx**（删除）— HTML 预览组件被移除
- **WebBrowserToolbar.tsx**（删除）— Web 浏览器工具栏被移除
- **ArtifactPanel.tsx**（修改）— Artifact 面板适配变更
- **FilePreviewBody.tsx**（修改）— 文件预览体适配变更
- **MarkdownPreview.tsx**（修改）— Markdown 预览适配变更
- **Sidebar.tsx**（修改）— 侧边栏布局变更
- **session-buckets.ts**（修改）— 会话桶逻辑变更
- **WebBrowserAnchor.tsx**（修改）— Web 浏览器锚点变更
- **WebBrowserHost.tsx**（修改）— 重大简化，移除大量旧逻辑
- **host-api.ts**（修改）— Host API 门面变更
- **providers.ts**（修改）— 提供者变更
- **workspace-context.ts**（修改）— 工作区上下文变更
- **AcpAssistantTurn.tsx**（修改）— ACP 助手轮次渲染变更
- **AcpAttachmentPart.tsx**（修改）— ACP 附件部分变更
- **AcpFileCard.tsx**（修改）— ACP 文件卡片变更
- **AcpMessageSegment.tsx**（修改）— ACP 消息段变更
- **AcpToolCallCard.tsx**（修改）— ACP 工具调用卡片变更
- **AcpTurnFileActivity.tsx**（修改）— ACP 轮次文件活动变更
- **ChatMessage.tsx**（修改）— 聊天消息变更
- **ExecutionGraphCard.tsx**（修改）— 执行图卡片变更
- **index.tsx (Chat)**（修改）— 聊天页面变更
- **acp-chat-session.ts**（修改）— ACP 聊天会话 store 变更
- **artifact-panel.ts**（修改）— Artifact 面板 store 变更
- **settings.ts**（修改）— 设置 store 变更

## Capabilities

### New Capabilities

无新增 capability。本次变更为纯代码同步，不涉及新功能规格。

### Modified Capabilities

无已有 capability 需要修改。本次变更不涉及 openspec/specs/ 中已有规格的行为变更。

## Impact

- **后端**：src/main/utils/openclaw/ 下约 19 个文件，新增 2 个文件（openclaw-upgrade-snapshot.ts、safe-fs.ts）
- **共享层**：src/main/utils/openclaw/shared/ 下 4 个文件
- **构建脚本**：bundle-openclaw.mjs（需确认 yuan-platform 中是否存在对应文件）
- **前端**：src/renderer/src/features/openclaw/ 下约 26 个文件，新增 4 个文件，删除 2 个文件
- **排除范围**：i18n 相关文件（shared/i18n/*、locales/*）、测试文件（tests/*）、harness 文档、GitHub workflows、README