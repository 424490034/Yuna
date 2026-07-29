# Tasks: openclaw-bugfix

## 一、Gateway 启动诊断增强

- [x] 1.1 编写 `startup-stderr.ts` 测试：stderr 分类规则（startup trace/info、token_mismatch/drop、code=1006/debug、ExperimentalWarning/debug、warn）
- [x] 1.2 编写 `startup-stderr.ts` 测试：GatewayStartupTraceCollector 阶段解析、累积、慢阶段检测
- [x] 1.3 实现 `startup-stderr.ts`：新增 GatewayStartupTraceStage/Summary 类型、GatewayStartupTraceCollector 类、增强 classifyGatewayStderrMessage
- [x] 1.4 编写 `process-launcher.ts` 测试：buildGatewayRuntimeEnv 环境变量注入
- [x] 1.5 实现 `process-launcher.ts`：新增 buildGatewayRuntimeEnv()、启动日志增强、进程退出判断改为 shouldReconnect
- [x] 1.6 实现 `manager.ts`：集成 GatewayStartupTraceCollector、慢阶段/慢启动诊断日志
- [x] 1.7 实现 `config-sync.ts`：移除旧版 channel 环境变量注入
- [x] 1.8 运行全部 Gateway 诊断测试，确认通过

## 二、工作区上下文恢复与增强

- [x] 2.1 编写 `workspace-context.ts` 测试：normalizeWorkspacePath、isDefaultWorkspacePath、formatWorkspacePath、getWorkspaceDisplayLabel、resolveEffectiveWorkspace
- [x] 2.2 实现 `lib/workspace-context.ts`：新增路径规范化、默认路径判断、显示标签等函数
- [x] 2.3 编写 `use-workspace-availability.ts` 测试：并发检查、窗口 focus 重新验证、状态映射
- [x] 2.4 实现 `hooks/use-workspace-availability.ts`：工作区可用性检查 hook
- [x] 2.5 实现 `stores/settings.ts`：新增 workspaceLabels 持久化、recentWorkspacePaths 管理
- [x] 2.6 实现 `components/layout/Sidebar.tsx`：按工作区分组 session、不可用工作区标记和删除、工作区标签重命名
- [x] 2.7 实现 `pages/Chat/ChatInput.tsx`：工作区选择器菜单、模型重载门控
- [x] 2.8 实现 `pages/Chat/index.tsx`：工作区恢复、@agent 首次发送记录、新建聊天继承全局工作区
- [x] 2.9 运行工作区相关测试，确认通过

## 三、Provider Model ID 编辑禁用

- [x] 3.1 编写 `model-options.ts` 测试：编辑模式下 model ID 不变
- [x] 3.2 实现 `lib/model-options.ts`：模型选项构建逻辑调整
- [x] 3.3 实现 `components/settings/ProvidersSettings.tsx`：编辑时 model ID 输入框禁用、显示提示
- [x] 3.4 运行 Provider 相关测试，确认通过

## 四、图片生成思考状态跨会话保持

- [x] 4.1 编写 `image-generation-status.ts` 测试：isImageGenerationPending（超时、已交付、终端回复判断）
- [x] 4.2 实现 `pages/Chat/image-generation-status.ts`：新增 isImageGenerationPending()、hasDeliveredImageGenerationResult()
- [x] 4.3 实现 `stores/chat.ts`：集成 isImageGenerationPending 用于 imageGenerating 状态
- [x] 4.4 运行图片生成状态测试，确认通过

## 五、Follow-up 自动滚动修复

- [x] 5.1 编写 `use-stick-to-bottom-instant.ts` 测试：ResizeObserver pin、逃逸锁定偏移量
- [x] 5.2 实现 `hooks/use-stick-to-bottom-instant.ts`：ESCAPE_FROM_LOCK_OFFSET_PX、pinToBottom、stopScroll
- [x] 5.3 运行自动滚动测试，确认通过

## 六、Markdown 代码高亮修复

- [x] 6.1 编写 `AcpMessageSegment.tsx` 测试：内联代码判断、代码块渲染、LaTeX 分隔符规范化
- [x] 6.2 实现 `pages/Chat/AcpMessageSegment.tsx`：code/pre renderer 修复、normalizeLatexDelimiters()
- [x] 6.3 实现 `components/file-preview/MarkdownPreview.tsx`：同样的 code/pre renderer 修复
- [x] 6.4 运行 Markdown 高亮测试，确认通过

## 七、集成验证

- [x] 7.1 运行 ESLint 检查修改的文件
- [x] 7.2 运行 TypeScript 类型检查修改的文件
- [x] 7.3 运行全部 jest 测试，确认无回归
- [x] 7.4 版权脱敏检查：grep 确认无 clawx/ClawX 残留
