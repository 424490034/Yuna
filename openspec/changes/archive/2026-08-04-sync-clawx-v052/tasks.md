# Tasks

## Wave 1：后端共享层 & 工具

- [ ] 1.1 同步 `shared/chat/session-title.ts` — 新增 SessionTitleSource 类型、getSessionDisplayTitle 函数
- [ ] 1.2 同步 `shared/host-api/contract.ts` — 简化 webBrowser 合约
- [ ] 1.3 同步 `shared/sidebar-layout.ts` — 新增 MAC_TRAFFIC_LIGHT_SAFE_INSET
- [ ] 1.4 同步 `shared/web-browser.ts` — 简化为仅保留 normalizeWebBrowserHtmlFileUrl
- [ ] 1.5 新增 `safe-fs.ts` — 安全递归删除工具
- [ ] 1.6 同步 `store.ts` — 新增 memorySearchFtsMigrationVersion 字段
- [ ] 1.7 同步 `browser-oauth.ts` — OAuth 变更

## Wave 2：后端核心 openclaw 模块

- [ ] 2.1 同步 `openclaw-auth.ts` — OpenClaw 2026.7.1 认证适配
- [ ] 2.2 同步 `openclaw-memory-search.ts` — FTS-only 内存搜索模式
- [ ] 2.3 新增 `openclaw-upgrade-snapshot.ts` — 升级快照备份工具
- [ ] 2.4 同步 `plugin-install-index.ts` — SQLite 路径变更 + removePluginInstallRecordsFromSqlite
- [ ] 2.5 同步 `plugin-install.ts` — 重大重构（peer link、path records、WeCom 兼容性）

## Wave 3：后端 Gateway & Services

- [ ] 3.1 同步 `config-sync.ts` — 批量同步配置适配
- [ ] 3.2 同步 `manager.ts` — Gateway 管理器变更
- [ ] 3.3 同步 `process-policy.ts` — 进程策略新增
- [ ] 3.4 同步 `startup-recovery.ts` — 启动恢复逻辑变更
- [ ] 3.5 同步 `acp-chat-service.ts` — ACP 聊天服务变更
- [ ] 3.6 同步 `cron-api.ts` — 定时任务 API 变更
- [ ] 3.7 同步 `web-browser-api.ts` — Web 浏览器 API 简化
- [ ] 3.8 同步 `provider-runtime-sync.ts` — 提供者运行时同步
- [ ] 3.9 同步 `registry.ts` — 提供者注册表变更

## Wave 4：后端 WebBrowser

- [ ] 4.1 同步 `web-browser-policy.ts` — Web 浏览器策略变更
- [ ] 4.2 同步 `web-browser-session.ts` — Web 浏览器会话简化

## Wave 5：前端 Shared & Components

- [ ] 5.1 同步 `host-api.ts` — Host API 门面变更
- [ ] 5.2 同步 `providers.ts` — 提供者变更
- [ ] 5.3 同步 `workspace-context.ts` — 工作区上下文变更
- [ ] 5.4 新增 `cron-session-history.ts` — 定时任务会话历史
- [ ] 5.5 新增 `local-html-browser.ts` — 本地 HTML 浏览器
- [ ] 5.6 同步 `Sidebar.tsx` — 侧边栏布局变更
- [ ] 5.7 同步 `session-buckets.ts` — 会话桶逻辑变更
- [ ] 5.8 新增 `BrowserLink.tsx` — 浏览器链接组件
- [ ] 5.9 同步 `ArtifactPanel.tsx` — Artifact 面板适配
- [ ] 5.10 同步 `FilePreviewBody.tsx` — 文件预览体适配
- [ ] 5.11 删除 `HtmlPreview.tsx` — HTML 预览组件移除
- [ ] 5.12 同步 `MarkdownPreview.tsx` — Markdown 预览适配

## Wave 6：前端 WebBrowser 组件

- [ ] 6.1 同步 `WebBrowserAnchor.tsx` — Web 浏览器锚点
- [ ] 6.2 同步 `WebBrowserHost.tsx` — 重大简化
- [ ] 6.3 删除 `WebBrowserToolbar.tsx` — Web 浏览器工具栏移除

## Wave 7：前端 Chat 页面组件

- [ ] 7.1 同步 `AcpAssistantTurn.tsx` — ACP 助手轮次
- [ ] 7.2 同步 `AcpAttachmentPart.tsx` — ACP 附件部分
- [ ] 7.3 同步 `AcpFileCard.tsx` — ACP 文件卡片
- [ ] 7.4 同步 `AcpMessageSegment.tsx` — ACP 消息段
- [ ] 7.5 同步 `AcpToolCallCard.tsx` — ACP 工具调用卡片
- [ ] 7.6 新增 `AcpToolCallsGroup.tsx` — ACP 工具调用折叠分组
- [ ] 7.7 同步 `AcpTurnFileActivity.tsx` — ACP 轮次文件活动
- [ ] 7.8 同步 `ChatMessage.tsx` — 聊天消息
- [ ] 7.9 同步 `ExecutionGraphCard.tsx` — 执行图卡片
- [ ] 7.10 同步 `index.tsx` — 聊天页面

## Wave 8：前端 Stores

- [ ] 8.1 同步 `acp-chat-session.ts` — ACP 聊天会话 store
- [ ] 8.2 同步 `artifact-panel.ts` — Artifact 面板 store
- [ ] 8.3 同步 `settings.ts` — 设置 store

## Wave 9：构建脚本 & 验证

- [ ] 9.1 同步 `bundle-openclaw.mjs` — 构建脚本更新
- [ ] 9.2 运行 typecheck 验证编译通过
- [ ] 9.3 运行 lint 检查代码质量

## Wave 10：集成验证

- [ ] 10.1 检查所有新增/修改的代码是否在业务逻辑中被引用和调用，确保无死代码
- [ ] 10.2 验证 openclaw-upgrade-snapshot 是否在 gateway 启动流程中被调用
- [ ] 10.3 验证 openclaw-memory-search FTS 模式是否在 config-sync 中被正确集成
- [ ] 10.4 验证 safe-fs 是否在 plugin-install 中被正确使用
- [ ] 10.5 验证 AcpToolCallsGroup 是否在 Chat 页面中被正确渲染
- [ ] 10.6 验证 BrowserLink 是否在文件预览中被正确引用
- [ ] 10.7 验证 cron-session-history 是否在 cron 相关业务中被集成
- [ ] 10.8 验证 local-html-browser 是否在文件预览中被正确集成