# Design Doc: openclaw-bugfix

## 架构决策

### 1. Gateway 启动诊断增强

**方案**：在现有 `startup-stderr.ts` 基础上扩展，新增启动追踪收集器。

**关键设计**：
- `GatewayStartupTraceCollector` 类：累积阶段计数、最后阶段、最慢阶段、最大总耗时
- stderr 分类规则增强：startup trace 行降为 info 级别；code=1006 WS 升级阶段降为 debug
- `buildGatewayRuntimeEnv()` 注入 `OPENCLAW_GATEWAY_STARTUP_TRACE=1` 和 `OPENCLAW_DISABLE_BONJOUR=1`
- 进程退出判断从检查当前状态改为检查 `shouldReconnect`，修复 Windows 竞态
- 慢阶段阈值：>10s 发出诊断日志；慢启动阈值：>30s 发出摘要

**适配点**：
- yuan-platform 的 `startup-stderr.ts` 已有 `classifyGatewayStderrMessage` 和 `recordGatewayStartupStderrLine`，在此基础上扩展
- `process-launcher.ts` 已有 `GATEWAY_FETCH_PRELOAD_SOURCE`，新增 `buildGatewayRuntimeEnv` 函数
- `manager.ts` 已有 EventEmitter 架构，集成 trace collector 不影响现有事件流

### 2. 工作区上下文恢复与增强

**方案**：扩展 `workspace-context.ts` 工具函数，新增 `use-workspace-availability` hook。

**关键设计**：
- `normalizeWorkspacePath()` - 去尾斜杠、处理 drive root、`/` 根路径
- `isDefaultWorkspacePath()` - 判断是否为默认 `~/.openclaw/workspace` 路径
- `formatWorkspacePath()` - home 目录替换为 `~` 的显示格式化
- `getWorkspaceDisplayLabel()` - 优先返回自定义标签，其次格式化路径
- `resolveEffectiveWorkspace()` - session > global > default 优先级，带 readOnly 标志
- `useWorkspaceAvailability(paths)` - 并发检查（最多 4 个），窗口 focus 时重新验证，返回状态映射

**Sidebar 工作区分组**：
- 按 `getSessionWorkspaceForGrouping()` 分组 session
- 不可用工作区组显示警告标记
- 删除操作：确认对话框 -> 顺序删除该组所有 session -> 清理 settings 中的 workspaceLabels

**ChatInput 工作区选择器**：
- DropdownMenu 展示最近工作区列表（recentWorkspacePaths，最多 10 个）
- 模型重载门控：等待 provider snapshot 完成后再清理不可用模型（修复 ACP 启动被打断）

**适配点**：
- yuan-platform 使用 styled-components + antd，DropdownMenu 用 antd Dropdown
- Sidebar 已有 `session-buckets.ts` 分组逻辑，在此基础上增加工作区分组
- settings store 使用 Zustand，新增 `workspaceLabels` 和 `recentWorkspacePaths` 字段

### 3. Provider Model ID 编辑禁用

**方案**：编辑现有 provider 时禁用 model ID 输入框。

**关键设计**：
- `ProvidersSettings.tsx` 中根据 `mode === 'edit'` 判断是否禁用 model ID 输入
- 显示提示信息：需要删除并重新创建 provider 来使用不同 model ID
- `model-options.ts` 中确保编辑模式不改变 model ID

**适配点**：
- yuan-platform 的 ProvidersSettings 使用 antd Form，通过 `disabled` prop 禁用 Input

### 4. 图片生成思考状态跨会话保持

**方案**：通过分析 segment messages 而非运行时状态来判断图片生成是否仍在进行。

**关键设计**：
- `isImageGenerationPending()` - 查找最后一个 `image_generate` 工具调用
- 超时判断：180s + 15s buffer
- 检查图片是否已交付
- 检查工具调用后是否有终端回复
- `hasDeliveredImageGenerationResult()` - 判断是否已交付图片生成结果

**适配点**：
- yuan-platform 的 `image-generation-status.ts` 已有基础结构，在此基础上扩展
- chat.ts store 集成 `isImageGenerationPending` 用于 `imageGenerating` 状态

### 5. Follow-up 自动滚动修复

**方案**：通过 ResizeObserver 实现即时贴底滚动。

**关键设计**：
- `ESCAPE_FROM_LOCK_OFFSET_PX = 70` - 用户手动向上滚动超过此值时逃逸锁定
- `active=true` 时通过 ResizeObserver 在每次布局变化时立即 pin 到底部
- 向下滚动（如 scroll-to-latest 动画）不会取消锁定
- key 变化时通过 hide-scroll-reveal 模式避免可见动画

**适配点**：
- yuan-platform 已有 `use-stick-to-bottom-instant.ts`，在此基础上修改

### 6. Markdown 代码高亮修复

**方案**：修复内联代码判断逻辑和代码块渲染。

**关键设计**：
- 内联代码判断：`!match && !className && !String(children).includes('\n')`
- 代码块渲染：保留 `className`（含 `language-xxx`）
- `pre` renderer：`overflow-x-auto whitespace-pre-wrap break-words`
- `normalizeLatexDelimiters()` - 将 `\[...\]` 和 `\(...\)` 转换为 `$$...$$` 和 `$...$`，跳过代码块内的内容

**适配点**：
- yuan-platform 使用 ReactMarkdown + remarkGfm，renderer 配置方式一致
- AcpMessageSegment 和 MarkdownPreview 都需要相同的修复

## 数据流

### Gateway 启动诊断数据流

```
process-launcher.ts
  buildGatewayRuntimeEnv() -> OPENCLAW_GATEWAY_STARTUP_TRACE=1
  child.stderr -> onStderrLine -> classifyGatewayStderrMessage()

startup-stderr.ts:
  classifyGatewayStderrMessage():
    "startup trace:" -> info
    token_mismatch -> drop
    code=1006 ws_upgrade -> debug
    ExperimentalWarning -> debug
    其他 -> warn

  GatewayStartupTraceCollector:
    record() -> 解析 "startup trace: <stage> <ms>ms total=<ms>ms"
    getSummary() -> { stageCount, lastStage, traceTotalMs, slowestStage, slowestStageMs }

manager.ts:
  慢阶段 > 10s -> 日志诊断
  慢启动 > 30s -> 摘要诊断
```

### 工作区可用性数据流

```
useWorkspaceAvailability(paths)
  -> hostApi.files.resolveWorkspaceContext(path)
  -> 窗口 focus 时重新验证
  -> Record<path, 'checking' | 'available' | 'unavailable'>

Sidebar:
  按 workspace 分组 session
  -> 不可用组显示警告
  -> 删除 -> 确认对话框 -> 顺序删除所有 session -> 清理 settings
```

## TDD 策略

### 后端测试（jest）

- `startup-stderr.test.ts` - stderr 分类和启动追踪测试
- `process-launcher.test.ts` - 环境变量注入测试

### 前端测试（jest + @testing-library/react）

- `workspace-context.test.ts` - 路径规范化、默认路径判断、显示标签
- `use-workspace-availability.test.tsx` - 工作区可用性检查 hook
- `model-options.test.ts` - 模型选项构建（编辑模式）
- `image-generation-status.test.ts` - 图片生成状态判断
- `use-stick-to-bottom-instant.test.ts` - 自动滚动行为
- `acp-message-segment.test.tsx` - Markdown 代码高亮和 LaTeX 分隔符

## 版权脱敏策略

- 所有代码中不出现 `clawx`、`ClawX`、`CLAWX` 等命名
- 注释不引用来源项目，改写为通用表达
- 变量命名使用 `openclaw` 或 yuan-platform 自己的命名约定
- 错误消息和日志不包含项目标识
