# 面板 import 闭包与 shell 依赖盘点

> 生成命令：`pnpm exec tsx scripts/ai-retirement/scanPanelImports.ts`（入口 `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx`）

## 1. 概览

| 指标 | 数值 |
| --- | --- |
| 闭包文件数 | 227 |
| CSS import 数 | 0 |
| 顶层副作用文件数（不含 css-import） | 37 |
| 外部包数 | 37 |
| 递归上限 | 2000（未截断） |

## 2. CSS 自 import 清单

无 CSS 自 import。

## 3. 顶层副作用清单

| 文件 | 类型 | 行号 |
| --- | --- | --- |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx` | top-level-exec | 342 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/ChatMarkdown.tsx` | top-level-exec | 427 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/ChatMarkdown.tsx` | top-level-exec | 442 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentActivityGroup.tsx` | top-level-exec | 49 |
| `src/renderer/packages/ide/src/features/yuna/i18n/createTranslate.ts` | top-level-exec | 25 |
| `src/renderer/packages/ide/src/features/yuna/i18n/I18nContext.tsx` | top-level-exec | 22 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentResultCard.tsx` | top-level-exec | 28 |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | top-level-exec | 12 |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | top-level-exec | 103 |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | top-level-exec | 104 |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoEnvironment.ts` | top-level-exec | 81 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentPreflightShell.tsx` | top-level-exec | 60 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 31 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 61 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 90 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 114 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 128 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 152 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 173 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 185 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 208 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 232 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 256 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 269 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 291 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 292 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 293 |
| `src/shared/data/presets/codeCliTools.ts` | top-level-exec | 294 |
| `src/renderer/packages/ide/src/features/yuna/utils/composerSegments.ts` | top-level-exec | 30 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/PreflightThinkingItem.tsx` | top-level-exec | 22 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/XdevToolCallCard.tsx` | top-level-exec | 88 |
| `src/renderer/packages/ide/src/styles/Color.ts` | top-level-exec | 208 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentDiffCard.tsx` | top-level-exec | 65 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentEditCard.tsx` | top-level-exec | 49 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentToolCard.tsx` | top-level-exec | 129 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/debugCard/AgentDebugCard.tsx` | top-level-exec | 40 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentBottomTodoPanel.tsx` | top-level-exec | 43 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentBottomQueuePanel.tsx` | top-level-exec | 57 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentBottomQueueItemRow.tsx` | top-level-exec | 35 |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | top-level-exec | 23 |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | top-level-exec | 24 |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | top-level-exec | 30 |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | top-level-exec | 59 |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | top-level-window | 24 |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | top-level-exec | 25 |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | top-level-window | 25 |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | top-level-exec | 26 |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | top-level-window | 26 |
| `src/renderer/packages/ide/src/features/yuna/components/services/ServiceListItemRow.tsx` | top-level-exec | 62 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpStream.tsx` | top-level-exec | 97 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpToolCard.tsx` | top-level-exec | 19 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpPermissionCard.tsx` | top-level-exec | 28 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpPermissionCard.tsx` | top-level-exec | 102 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpStatusCard.tsx` | top-level-exec | 22 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpQueueBar.tsx` | top-level-exec | 22 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpQueueBar.tsx` | top-level-exec | 125 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` | top-level-exec | 46 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | top-level-exec | 189 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | top-level-exec | 190 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | top-level-exec | 191 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | top-level-exec | 192 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | top-level-exec | 193 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | top-level-exec | 194 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | top-level-exec | 195 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | top-level-exec | 196 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 324 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 334 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 344 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 360 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 376 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 392 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 409 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 419 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 429 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 439 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 449 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 466 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 476 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 486 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 496 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | top-level-exec | 506 |
| `src/renderer/packages/ide/src/features/yuna/extensions/extHostEntry.ts` | top-level-exec | 230 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/ComposerActionsContext.tsx` | top-level-exec | 21 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamRoleAvatarUrls.ts` | top-level-exec | 1 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamRoleAvatarUrls.ts` | top-level-exec | 7 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/TurnTimeline.tsx` | top-level-exec | 144 |
| `src/renderer/packages/ide/src/features/yuna/utils/streamingStore.ts` | top-level-exec | 25 |

## 4. Context 依赖聚合

| Context | 调用文件 |
| --- | --- |
| `useAppShellChromeCore` | `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` |
| `useAppShellGitActions` | `src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` |
| `useAppShellGitFiles` | `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx` |
| `useAppShellGitMeta` | `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` |
| `useAppShellSettings` | `src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` |
| `useI18n` | `src/renderer/packages/ide/src/features/yuna/components/panel/AgentToolCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AsyncJobAsideCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/CompactionNoticeCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/services/ServiceListPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ToolApprovalCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentMistakeLimitDialog.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentFirstChunkGateDialog.tsx` |

## 5. 外部依赖 Top 20

| 包名 | 直接导入文件数 |
| --- | --- |
| `react` | 70 |
| `styled-components` | 11 |
| `@codingame/monaco-vscode-api` | 10 |
| `react-dom` | 7 |
| `antd` | 6 |
| `monaco-editor` | 5 |
| `@codingame/monaco-vscode-configuration-service-override` | 3 |
| `@codingame/monaco-vscode-extensions-service-override` | 3 |
| `axios` | 3 |
| `react-markdown` | 3 |
| `remark-gfm` | 3 |
| `@chenglou/pretext` | 2 |
| `@codingame/monaco-vscode-files-service-override` | 2 |
| `@codingame/monaco-vscode-textmate-service-override` | 2 |
| `@dnd-kit/sortable` | 2 |
| `axios-hooks` | 2 |
| `store` | 2 |
| `@ant-design/icons` | 1 |
| `@codingame/monaco-vscode-css-default-extension` | 1 |
| `@codingame/monaco-vscode-editor-api` | 1 |

## 6. 结论

结论：与 design.md §9.3 不一致——发现 CSS 自 import 0 处、顶层副作用文件 37 个，需按第 2、3 节清单在适配层或迁移阶段处理。

Context 依赖共 6 项；若包含 `appShellContexts` 系列，需在适配层以 props / 默认值补位。
