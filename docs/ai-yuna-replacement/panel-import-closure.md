# 面板 import 闭包与 shell 依赖盘点

> 生成命令：`pnpm exec tsx scripts/ai-retirement/scanPanelImports.ts`（入口 `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx`）

## 1. 概览

| 指标 | 数值 |
| --- | --- |
| 闭包文件数 | 227 |
| CSS import 数 | 0 |
| module-load-calls 文件数 / 总调用数 | 37 / 91 |
| real-side-effects 文件数 / 总位置数 | 5 / 16 |
| 其中 document/window 副作用位置数 | 3 |
| context 覆盖数 | 7 |
| 外部包数 | 37 |
| 递归上限 | 2000（未截断） |

## 2. CSS 自 import 清单

无 CSS 自 import。

## 3. 模块加载期调用（module-load-calls）

> 口径：模块顶层执行的全部调用，含声明初始化（`const x = f()`）、IIFE 与语句级调用；其中大量为 `memo` / `styled` / `define*` 等纯初始化包装，不等同副作用。

| 文件 | 调用数 |
| --- | --- |
| `src/shared/data/presets/codeCliTools.ts` | 17 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamPresetCatalog.ts` | 16 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/appShellContexts.tsx` | 8 |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 5 |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | 4 |
| `src/renderer/packages/ide/src/features/yuna/utils/teamRoleAvatarUrls.ts` | 4 |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | 4 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpPermissionCard.tsx` | 2 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpQueueBar.tsx` | 2 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/ChatMarkdown.tsx` | 2 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentActivityGroup.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentBottomQueueItemRow.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentBottomQueuePanel.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentBottomTodoPanel.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpStatusCard.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpStream.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpToolCard.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentDiffCard.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentEditCard.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentPreflightShell.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentResultCard.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/AgentToolCard.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/debugCard/AgentDebugCard.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/PreflightThinkingItem.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/TurnTimeline.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/panel/XdevToolCallCard.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/services/ServiceListItemRow.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/components/shell/ComposerActionsContext.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/extensions/extHostEntry.ts` | 1 |
| `src/renderer/packages/ide/src/features/yuna/i18n/createTranslate.ts` | 1 |
| `src/renderer/packages/ide/src/features/yuna/i18n/I18nContext.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/utils/composerSegments.ts` | 1 |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoEnvironment.ts` | 1 |
| `src/renderer/packages/ide/src/features/yuna/utils/streamingStore.ts` | 1 |
| `src/renderer/packages/ide/src/styles/Color.ts` | 1 |

## 4. 真实副作用清单（real-side-effects）

> 口径：在 module-load-calls 基础上，仅保留 document/window/globalThis 访问与写入、事件/IPC 注册、axios/monaco 等库级注册。

| 文件 | 行号 | 类型 | callee |
| --- | --- | --- | --- |
| `src/renderer/packages/ide/src/features/yuna/i18n/I18nContext.tsx` | 23 | global-write | - |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 12 | library-config | `loader.config` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 103 | theme-register | `monaco.editor.defineTheme` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 103 | nested-call | `buildVoidThemeData` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 104 | theme-register | `monaco.editor.defineTheme` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 104 | nested-call | `buildVoidThemeData` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoEnvironment.ts` | 81 | module-init | `installMonacoEnvironment` |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | 23 | axios-create | `axios.create` |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | 24 | nested-call | `getBaseURL` |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | 30 | axios-interceptor | `axiosInstance.interceptors.response.use` |
| `src/renderer/packages/ide/src/config/setupAxios.ts` | 59 | axios-interceptor | `axiosInstance.interceptors.request.use` |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | 24 | window-access | - |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | 25 | global-register | `window.electron.ipcRenderer.once` |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | 25 | window-access | `window.electron.ipcRenderer.once` |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | 26 | window-access | - |
| `src/renderer/packages/ide/src/utils/backendReady.ts` | 27 | ipc-invoke | `window.electron.ipcRenderer.invokeMessage` |

## 5. Context 依赖聚合

| Context | 调用文件 |
| --- | --- |
| `useAppShellChromeCore` | `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` |
| `useAppShellGitActions` | `src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` |
| `useAppShellGitFiles` | `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx` |
| `useAppShellGitMeta` | `src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` |
| `useAppShellSettings` | `src/renderer/packages/ide/src/features/yuna/components/panel/ComposerGitBranchRow.tsx` |
| `useI18n` | `src/renderer/packages/ide/src/features/yuna/components/panel/ChatMarkdown.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentPreflightShell.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/menus/ComposerPlusMenu.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/PreflightThinkingItem.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentCommandCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentEditCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentToolCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/debugCard/AgentDebugCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/debugCard/DebugSectionRenderer.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ComposerThoughtBlock.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AsyncJobAsideCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/CompactionNoticeCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ChangeReviewBar.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ChangeSummaryBar.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/services/ServiceListPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpStream.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpPlanCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatTerminalCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpPermissionCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpStatusCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpQueueBar.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatUsageBar.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpBadge.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/editor/EditorSettingsPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/menus/ModelPickerDropdown.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/PlanQuestionDialog.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/UserInputRequestDialog.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/SkillScopeDialog.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/RuleWizardDialog.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/SubagentScopeDialog.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/ToolApprovalCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/CfgApprovalCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentMistakeLimitDialog.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/AgentFirstChunkGateDialog.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/PlanReviewPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/TeamPlanReviewPanel.tsx`<br>`src/renderer/packages/ide/src/features/yuna/components/panel/TeamPlanRevisionCard.tsx`<br>`src/renderer/packages/ide/src/features/yuna/hooks/useBottomQueueActions.ts` |
| `useI18nOptional` | `src/renderer/packages/ide/src/features/yuna/hooks/useTeamSession.ts` |

## 6. 外部依赖 Top 20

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

## 7. 结论

对照依据：`docs/ai-yuna-replacement/design.md:32`（决策 2）承诺「面板依赖树自 import CSS：0 处、模块级 document/window 副作用：0 处」。

- CSS 自 import：0 处 ✅ 与 design.md:32 一致。
- 模块级 document/window 副作用：3 处 ❌ 与 design.md:32 不一致；backendReady.ts 在模块加载期访问 window 并注册 IPC 监听。
- 其他真实副作用：13 处（axios/monaco/globalThis 等）；design.md:32 未逐项承诺为 0，但 import 时即执行，属于嵌入适配风险。

准确表述：面板依赖树自 import CSS 0 处；模块级 document/window 副作用 3 处；真实模块初始化副作用 16 处。module-load-calls 的 37 个文件仅为加载期调用（多为 memo/styled/define*），不能等同副作用。不能表述为「import 组件本身不引入任何样式或副作用」。

Context 依赖共 7 项；若包含 `appShellContexts` 系列，需在适配层以 props / 默认值补位；`useI18n` 对应必需 I18nContext。
