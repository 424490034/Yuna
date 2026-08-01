# Tasks: Cherry Studio QuickPanel 迁移

## Wave 1: QuickPanel 组件体系（基础层）

- [x] T1: 迁移 QuickPanel 浮层容器组件（QuickPanel.tsx）
- [x] T2: 迁移 QuickPanel 搜索输入组件（QuickPanelInput.tsx + 拼音搜索）
- [x] T3: 迁移 QuickPanel 列表面板组件（QuickPanelList.tsx + section 分组）
- [x] T4: 迁移 QuickPanel 列表项组件（QuickPanelItem.tsx）
- [x] T5: 迁移面板符号常量和类型定义（symbols.ts + types.ts）
- [x] T6: 迁移 QuickPanel 搜索别名工具（searchAliases.ts）

## Wave 2: Tool Launcher 注册系统（注册层）

- [x] T7: 定义 ComposerToolLauncher 类型和接口（types.ts）
- [x] T8: 实现 defineTool 注册函数（defineTool.ts）
- [x] T9: 实现 ToolRuntime 运行时管理（ToolRuntime.tsx）
- [x] T10: 实现 UnifiedQuickPanel 聚合逻辑（unifiedPanel.ts）
- [x] T11: 注册现有命令为 Tool Launcher（/clear /compact 等）

## Wave 3: Suggestion 扩展重构（编辑器层）

- [x] T12: 重构 suggestionExtension.ts 为三个独立源（`/` `@` `#`）
- [x] T13: 实现 `/` 命令分流（action 命令直接执行，文本命令插入 token）
- [x] T14: 实现 `@` 实体引用 suggestion 源（useEntityReferenceSource.ts）
- [x] T15: 实现 `#` 知识库 suggestion 源（useKnowledgeBaseSource.ts）
- [x] T16: 扩展 ComposerTokenNode 支持 reference/knowledge token 渲染

## Wave 4: 实体引用 + 知识库面板（功能层）

- [x] T17: 实现 @ 面板历史对话查询（近期对话 + 搜索）
- [x] T18: 实现 @ 面板 transcript 异步加载和 reference token 填充
- [x] T19: 实现 # 面板知识库列表查询和 knowledge token 插入
- [x] T20: 实现 @ 面板文件引用（Agent 模式，可选）

## Wave 5: 模型提及 + 工具栏（UI 层）

- [x] T21: 实现 ModelSelector 工具栏组件
- [x] T22: 管理 mentionedModels 状态（独立于编辑器）
- [x] T23: @ 面板从模型提及切换为实体引用

## Wave 6: 数据流修复（集成层）

- [x] T24: 修复 V2ChatContent tokens → capabilities 转换
- [x] T25: 修复后端 chat.ts 接收 knowledgeBaseIds
- [x] T26: 修复 aiRuntime agent 消费 knowledgeBaseIds
- [x] T27: 端到端数据流集成测试

## Wave 7: 清理与收尾

- [x] T28: 删除旧 commandItems.tsx（替换为 Tool Launcher 注册）
- [x] T29: 删除旧 modelItems.tsx（模型提及移到工具栏）
- [x] T30: 删除旧 knowledgeItems.tsx（替换为知识库面板）
- [x] T31: 全量 lint + typecheck 检查
- [x] T32: 回归测试（现有输入栏功能不受影响）