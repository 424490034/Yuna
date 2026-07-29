## Why

yuan-platform 的 openclaw 模块在 0.5.0 同步后，ClawX 发布了 v0.5.1，包含 6 项 Bug 修复和体验增强。这些修复涉及 Gateway 启动诊断、工作区上下文恢复、Provider 模型 ID 编辑、图片生成状态保持、自动滚动和 Markdown 代码高亮等方面。为避免 yuan-platform 的 openclaw 模块与上游持续分叉、功能滞后，需要同步这 6 项修复，并适配 yuan-platform 的 nodeServer + styled-components/antd 架构。

**核心目标**：完整同步 ClawX 0.5.0 -> 0.5.1 的 6 项 Bug 修复，确保功能对齐，适配 yuan-platform 架构规范，所有代码进行版权脱敏（不出现 ClawX 相关命名和标识）。

## What Changes

### 一、Gateway 启动诊断增强（commit 378e01e）

**后端（src/main/utils/openclaw/gateway/）**：

- 修改 `startup-stderr.ts` - 新增启动追踪阶段解析、GatewayStartupTraceCollector 类、stderr 分类增强
- 修改 `process-launcher.ts` - 新增 buildGatewayRuntimeEnv()、启动日志增强、进程退出判断修复
- 修改 `manager.ts` - 集成启动追踪收集器、慢阶段和慢启动诊断日志
- 修改 `config-sync.ts` - 移除被忽略的旧版 channel 环境变量

### 二、工作区上下文恢复与增强（commits 5d0099a, a42a7e4, d501bad, 951ca13, cd0d95a）

- 修改 `lib/workspace-context.ts` - 新增路径规范化、默认路径判断、显示标签等函数
- 新增 `hooks/use-workspace-availability.ts` - 工作区可用性检查
- 修改 `components/layout/Sidebar.tsx` - 工作区分组、不可用工作区删除
- 修改 `pages/Chat/ChatInput.tsx` - 工作区选择器、模型重载门控
- 修改 `pages/Chat/index.tsx` - 工作区恢复、@agent 首次发送记录
- 修改 `stores/settings.ts` - workspaceLabels 持久化、recentWorkspacePaths

### 三、Provider Model ID 编辑禁用（commit 26d20fd）

- 修改 `components/settings/ProvidersSettings.tsx` - 编辑时 model ID 禁用
- 修改 `lib/model-options.ts` - 模型选项构建逻辑调整

### 四、图片生成思考状态跨会话保持（commit c96b233）

- 修改 `pages/Chat/image-generation-status.ts` - 新增 isImageGenerationPending()
- 修改 `stores/chat.ts` - 集成图片生成状态

### 五、Follow-up 自动滚动修复（commit 91836cd）

- 修改 `hooks/use-stick-to-bottom-instant.ts` - ResizeObserver 即时 pin、逃逸锁定

### 六、Markdown 代码高亮修复（commit fb19cc6）

- 修改 `pages/Chat/AcpMessageSegment.tsx` - 代码块渲染修复、LaTeX 分隔符规范化
- 修改 `components/file-preview/MarkdownPreview.tsx` - 同样的 code/pre renderer 修复

## Capabilities

### New Capabilities

无新增 capability。所有修复均为对已有功能的增强和 Bug 修复。

### Modified Capabilities

无 spec 级别需求变更。所有修改均为实现层面的修复和增强。

## Impact

### 受影响的后端代码

- `src/main/utils/openclaw/gateway/startup-stderr.ts`
- `src/main/utils/openclaw/gateway/process-launcher.ts`
- `src/main/utils/openclaw/gateway/manager.ts`
- `src/main/utils/openclaw/gateway/config-sync.ts`

### 受影响的前端代码

- `src/renderer/src/features/openclaw/lib/workspace-context.ts`
- `src/renderer/src/features/openclaw/lib/model-options.ts`
- `src/renderer/src/features/openclaw/hooks/use-workspace-availability.ts`（新增）
- `src/renderer/src/features/openclaw/hooks/use-stick-to-bottom-instant.ts`
- `src/renderer/src/features/openclaw/components/layout/Sidebar.tsx`
- `src/renderer/src/features/openclaw/components/settings/ProvidersSettings.tsx`
- `src/renderer/src/features/openclaw/components/file-preview/MarkdownPreview.tsx`
- `src/renderer/src/features/openclaw/pages/Chat/index.tsx`
- `src/renderer/src/features/openclaw/pages/Chat/ChatInput.tsx`
- `src/renderer/src/features/openclaw/pages/Chat/AcpMessageSegment.tsx`
- `src/renderer/src/features/openclaw/pages/Chat/image-generation-status.ts`
- `src/renderer/src/features/openclaw/stores/chat.ts`
- `src/renderer/src/features/openclaw/stores/settings.ts`

### 依赖变更

无新增依赖。

### 测试

- 按 TDD 方式为每个修复编写 jest 测试用例
- 参考 ClawX 的 vitest 测试用例适配为 jest
- 后端逻辑层采用 TDD 模型

### 版权脱敏

- 所有同步代码不出现 ClawX / clawx 相关字段和命名
- 注释和代码风格脱敏，不直接搬运带有项目标识的注释
