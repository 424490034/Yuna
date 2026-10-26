import type { useI18n } from './i18n/I18nContext';

/* 主应用唯一允许引用的 Yuna 面板入口：仅做导出收敛，不引入 CSS 或执行副作用代码 */
export { AgentChatPanel } from './components/panel/AgentChatPanel';
export type { AgentChatPanelProps } from './components/panel/AgentChatPanel';
export { AgentLeftSidebar } from './components/sidebar/AgentLeftSidebar';
export { AgentAgentCenterColumn } from './components/shell/AgentAgentCenterColumn';
export { I18nProvider, useI18n } from './i18n/I18nContext';
export type I18nContextValue = ReturnType<typeof useI18n>;
