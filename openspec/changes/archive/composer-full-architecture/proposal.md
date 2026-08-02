## Why

当前 Composer 组件采用扁平架构，`Inputbar` 直接承担了编辑器 UI、业务逻辑、状态管理的全部职责。同步自 Cherry Studio 的 5 层 composer 架构（编辑器层 → 变体层 → 覆盖层 → Slot 层 → 页面层）虽已同步文件但未接入，导致 59 个文件、40+ 个 hooks 处于死代码状态。需要启用完整的分层架构，使代码结构与上游保持一致，降低后续同步成本。

## What Changes

### 架构变更
- **替换 Inputbar 为 ComposerSurface**：将底层编辑器从 `Inputbar` 替换为 `ComposerSurface`（cherry-studio 的实际输入栏组件）
- **激活变体层**：接入 `ChatComposer`（Chat 场景）和 `AgentComposer`（Agent 场景），替换 `Inputbar` 的 props 式场景区分
- **激活工具运行时**：接入 `ComposerToolRuntimeProvider` + `ComposerToolRuntimeHost`，将工具注册/状态管理从 props 驱动改为 Provider 驱动
- **激活顶层文件**：接入 `ComposerSurface` 依赖的 `composerPreset`、`draft/serialize`、`draft/deserialize`、`tokenNode`、`useComposerEditorFrameSizing`、`useCompactComposerPresentation` 等文件
- **激活 tokenView 体系**：接入 `tokenView/ComposerToken` 等 token 渲染组件
- **适配 V2ChatContent**：将 `V2ChatContent` 中的 `Inputbar` 引用替换为 `ComposerSurface` + `ChatComposer`

### 依赖激活
- L2 `toolRuntime/` + `tools/` 完整工具运行时系统
- L3 `ChatComposer` + `AgentComposer` 变体组件
- L4 `ComposerSurface` + `tokenView/` + 顶层文件
- L5 `paste/` 清理重复的 `pasteHandling.ts`

### 删除/废弃
- **BREAKING**: 废弃 `Inputbar` 组件，替换为 `ComposerSurface` + `ChatComposer`/`AgentComposer`
- 删除 `paste/pasteHandling.ts`、`paste/usePasteHandler.ts`、`paste/useFileDragDrop.ts`（重复实现）

## Capabilities

### New Capabilities
- `composer-surface`: ComposerSurface 编辑器组件，提供 TipTap 富文本编辑、工具栏、附件区、token 渲染等能力
- `composer-tool-runtime`: 工具运行时系统，提供声明式工具注册、scope 过滤、状态管理、launcher 调度
- `composer-variants`: ChatComposer/AgentComposer 变体组件，提供 Chat/Agent 场景的差异化业务逻辑
- `composer-stage-layout`: ConversationComposerStage 布局引擎，提供 home/docked 双模式布局

### Modified Capabilities
- `ai-shared`: 更新 V2ChatContent 集成方式，从 `Inputbar` 改为 `ComposerSurface` + 变体体系

## Impact

- **前端组件**：`Inputbar` 废弃，所有使用 `Inputbar` 的地方替换为 `ComposerSurface` + `ChatComposer`/`AgentComposer`
- **V2ChatContent**：重构 composer 渲染逻辑，集成 `ConversationComposerStage` 布局引擎
- **UnifiedAiChatPanel**：适配新的 composer 集成方式
- **测试**：`ComposerInputbar.test.tsx` 等 Inputbar 测试需迁移到 `ComposerSurface` 测试
- **死代码**：59 个死文件被激活，L5 3 个死文件被删除