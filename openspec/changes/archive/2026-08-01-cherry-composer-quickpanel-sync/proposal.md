## Why

yuan-platform 当前的输入栏 `/` `@` `#` 三个快捷键面板功能与 Cherry Studio 存在显著差距：
- `/` 面板仅有 8 个静态硬编码命令，其中 5 个 action 类命令（上传文件、切换模型等）行为错误（插入 token 而非执行操作）
- `@` 面板语义错位（应为实体引用，当前为模型提及），且数据流在 V2ChatContent 层断裂
- `#` 面板数据流同样断裂，后端 Agent 运行时从未消费 `knowledgeBaseIds`
- 缺少 `ComposerToolLauncher` 动态注册系统和 `UnifiedQuickPanel` 统一面板架构，无法支持 Skills、工具、命令的动态扩展

本变更将 Cherry Studio 成熟的 `/` `@` `#` 功能体系完整迁移至 yuan-platform，实现功能对齐。

## What Changes

- **BREAKING**：`@` 语义从"模型提及"变更为"实体引用"（历史对话/工作区文件），模型提及移至工具栏独立状态
- 新增 `ComposerToolLauncher` 声明式注册系统，支持 `popover` 和 `root-panel` 双源
- 新增 `UnifiedQuickPanel` 统一根面板，聚合 Tools + Skills + Commands + Resources
- 迁移 `QuickPanel` 组件体系（嵌套子面板、拼音搜索、section 排序）
- 新增 `@` 实体引用功能（历史对话/文件引用 + 异步 transcript 加载）
- 修复 `#` 知识库面板数据流（前端 tokens → V2ChatContent → 后端 → Agent 运行时）
- 修复 `/` 命令面板行为（action 类命令直接执行，文本类命令插入 token）
- 新增 `/` 面板动态注册能力（Skills、工具可注册到根面板）
- 修复 `V2ChatContent` 数据流：`tokens` 中的 `model`/`knowledge` 类型正确转换为 `mentionedModels`/`knowledgeBaseIds`
- 新增模型提及工具栏组件（独立 React 状态，非编辑器 suggestion）

## Capabilities

### New Capabilities

- `composer-tool-launcher`: ComposerToolLauncher 声明式注册系统，支持工具/技能/命令的动态注册、双源（popover + root-panel）、section 分类、排序、搜索别名
- `composer-quick-panel`: UnifiedQuickPanel 统一根面板，聚合 `/` 面板的所有注册项，支持嵌套子面板、拼音搜索、section 排序、动态过滤
- `composer-entity-reference`: `@` 实体引用功能，支持引用历史对话（Topics）和工作区文件，异步加载 transcript 到 reference token
- `composer-knowledge-panel`: `#` 知识库面板，选择知识库并插入 knowledge token，端到端数据流到 Agent 运行时
- `composer-data-flow`: 编辑器 tokens 到 V2ChatContent 到后端 Agent 运行时的完整数据流修复

### Modified Capabilities

- `composer-input-bar`: 现有输入栏 `/` `@` `#` 面板的架构重构，从静态硬编码改为动态注册系统

## Impact

- **前端**：`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/` 下新增 `toolLauncher/`、`quickPanel/` 重构、`entityReference/` 等模块
- **前端**：`src/renderer/src/components/ai/shared/V2ChatContent/` 修复 `tokens` 到 `capabilities` 的转换逻辑
- **前端**：`src/renderer/src/components/ai/shared/Messages/Inputbar/` 新增模型提及工具栏组件
- **后端**：`src/main/utils/nodeServer/server/app/ai/chat.ts` 透传 `knowledgeBaseIds`
- **后端**：`src/main/utils/aiRuntime/` Agent 运行时消费 `knowledgeBaseIds` 字段
- **依赖**：无新增 npm 依赖（复用 tiptap、antd、styled-components）