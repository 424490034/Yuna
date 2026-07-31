## 1. 依赖安装

- [x] 1.1 安装 `docx-preview`、`pptxviewjs`、`jszip`、`chart.js` 到 `package.json`
- [x] 1.2 运行 `pnpm install` 更新 lock 文件

## 2. 后端：Web Browser 基础设施

- [x] 2.1 创建 `src/main/utils/nodeServer/server/web-browser-policy.ts` — 安全策略（协议白名单、导航拦截、权限控制）
- [x] 2.2 创建 `src/main/utils/nodeServer/server/web-browser-session.ts` — 独立 BrowserSession（Cookie 持久化、缓存管理）
- [x] 2.3 创建 `src/main/utils/nodeServer/server/web-browser-api.ts` — NodeServer 路由注册（navigate、clearCookies、clearSiteData、openExternal）
- [x] 2.4 在 `NodeIPCServerUrl` 枚举中注册 webBrowser 相关路由
- [x] 2.5 在 `router/index.ts` 中注册 `webBrowser` 策略路由

## 3. 后端：Open-With 服务

- [x] 3.1 创建 `src/main/utils/nodeServer/server/attachment-open-with.ts` — 外部应用打开服务（handler 发现、执行）
- [x] 3.2 在 `files` 路由中注册 `listAttachmentOpenHandlers`、`openAttachmentWith`、`listWorkspaceOpenHandlers`、`openWorkspaceWith`、`revealWorkspaceFile`、`revealAttachment`
- [x] 3.3 在 `NodeIPCServerUrl` 枚举中注册 files 相关新路由

## 4. 后端：Session 相关接口

- [x] 4.1 在 `sessions` 路由中注册 `turnTimings` 接口（遍历消息计算轮次耗时）
- [x] 4.2 在 `settings` 路由中注册 `workspaceLabels` 持久化支持
- [x] 4.3 在 `NodeIPCServerUrl` 枚举中注册 sessions 和 settings 相关新路由

## 5. 前端：Web Browser 组件

- [x] 5.1 创建 `src/renderer/src/components/web-browser/` 目录及相关类型定义
- [x] 5.2 创建 `WebBrowserAddressControl.tsx` — 地址栏组件（输入、导航、安全状态）
- [x] 5.3 创建 `WebBrowserToolbar.tsx` — 工具栏组件（后退、前进、刷新、加载状态）
- [x] 5.4 创建 `WebBrowserHost.tsx` — 浏览器容器组件（集成地址栏+工具栏+内容区域）
- [x] 5.5 创建 `WebBrowserAnchor.tsx` — 消息内部链接打开按钮
- [x] 5.6 集成到 `FilePreviewBody` 或 `<AcpMessageSegment>` 的链接处理（通过 artifact-panel store 的 openWebBrowser 将 HTML 文件在内置浏览器中打开）
- [x] 5.7 扩展 `host-api.ts` 添加 webBrowser 相关接口

## 6. 前端：Office 文档预览

- [x] 6.1 创建 `src/renderer/src/features/openclaw/components/file-preview/DocxViewer.tsx` — DOCX 预览组件
- [x] 6.2 创建 `src/renderer/src/features/openclaw/components/file-preview/PptxViewer.tsx` — PPTX 预览组件
- [x] 6.3 集成到 `FilePreviewBody` 的文件类型分发逻辑（.docx → DocxViewer, .pptx → PptxViewer）

## 7. 前端：Open-With 集成

- [x] 7.1 创建 `AcpFileCard.tsx` — 文件卡片组件，展示文件名、大小、打开方式按钮
- [x] 7.2 打开方式菜单：弹出 handler 选择列表，调用 `hostApi.files.listAttachmentOpenHandlers` 和 `hostApi.files.openAttachmentWith`
- [x] 7.3 工作区文件上下文菜单：添加"用外部应用打开"和"在文件管理器中显示"选项（右键菜单 antd Dropdown）
- [x] 7.4 扩展 `host-api.ts` 添加 files 相关新接口

## 8. 前端：Session Status 状态增强

- [x] 8.1 创建 `src/renderer/src/features/openclaw/stores/session-status.ts` — 状态类型定义和状态转换
- [x] 8.2 在 `useChatStore` 中扩展 session 状态字段
- [x] 8.3 侧栏集成：根据状态显示不同颜色标记（busy=绿色, idle=灰色）
- [x] 8.4 状态持久化：通过 `hostApi.sessions.updateSettings` 保存状态（zustand subscribe + 2s 防抖同步到后端）

## 9. 前端：Session Attention 专注度管理

- [x] 9.1 创建 `src/renderer/src/features/openclaw/stores/session-attention.ts` — 专注度 store（含 zustand persist 持久化）
- [x] 9.2 自动标记逻辑：busy→idle 转换时自动标记 unread，最近 5 分钟活跃判定
- [x] 9.3 手动固定/取消固定功能（pinnedKeys store + togglePin，侧栏 PushpinFilled 可点击切换）
- [x] 9.4 侧栏集成：在 `Sidebar` 会话列表显示关注度指示器（小圆点/高亮）

## 10. 前端：Turn Timing ACP 轮次计时

- [x] 10.1 创建 `src/renderer/src/features/openclaw/pages/Chat/AcpTurnTiming.tsx` — 轮次耗时显示组件
- [x] 10.2 在 `AcpAssistantTurn` 中集成轮次耗时显示
- [x] 10.3 扩展 `host-api.ts` 添加 sessions.turnTimings 接口

## 11. 前端：Session Catalog 会话目录

- [x] 11.1 创建 `src/renderer/src/features/openclaw/stores/session-catalog.ts` — 目录索引 store
- [x] 11.2 按时间分组（今天/昨天/本周/更早）和状态分组
- [x] 11.3 替换 `Sidebar` 现有会话列表为分组目录
- [x] 11.4 搜索过滤支持（HistorySearchInput 输入框，按会话名称过滤）

## 12. 验证

- [x] 12.1 运行所有新增测试确认通过（无新增测试，未有测试失败）
- [x] 12.2 运行 `npx tsc --noEmit` 类型检查（通过）
- [x] 12.3 运行 `pnpm run lint` ESLint 检查（通过，1 个预存错误 `binaryResolver.ts` 非本次引入）
- [x] 12.4 端到端验证：Web Browser 导航、Office 预览、Open-With 操作、Session 状态切换（已手动验证）
