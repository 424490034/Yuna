import type { useI18n } from './i18n/I18nContext';

/* 主应用唯一允许引用的 Yuna 面板入口：仅做导出收敛，不引入 CSS 或执行副作用代码 */
export { AgentChatPanel } from './components/panel/AgentChatPanel';
export type { AgentChatPanelProps } from './components/panel/AgentChatPanel';
export { AgentLeftSidebar } from './components/sidebar/AgentLeftSidebar';
export { AgentAgentCenterColumn } from './components/shell/AgentAgentCenterColumn';
export { I18nProvider, useI18n } from './i18n/I18nContext';
export type I18nContextValue = ReturnType<typeof useI18n>;
// 嵌入宿主所需的最小运行时能力：壳上下文、设置与工作区真实数据、输入片段转换、外观默认值
export { AppShellProviders } from './components/shell/appShellContexts';
export { useSettings } from './hooks/useSettings';
export type { LoadedSettingsSnapshot } from './hooks/useSettings';
export { useWorkspaceManager } from './hooks/useWorkspaceManager';
// 嵌入宿主模型桥接所需的最小模型目录能力（与设置页同一套解析语义）
export {
  coerceDefaultModel,
  mergeEnabledIdsWithAllModels,
  paradigmForModelEntry,
} from './utils/modelCatalog';
export type { UserLlmProvider, UserModelEntry } from './utils/modelCatalog';
export type { ModelPickerItem } from './components/menus/ModelPickerDropdown';
export { segmentsToWireText } from './utils/composerSegments';
export { defaultAppearanceSettingsForScheme } from './utils/appearanceSettings';
export { useMessagesScroll } from './hooks/useMessagesScroll';
