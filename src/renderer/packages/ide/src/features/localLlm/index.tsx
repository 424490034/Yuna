/**
 * 本地 LLM 管理页入口：只组装控制器 Provider 与内容组件。
 */
import type { ReactElement } from 'react';
import { I18nProvider } from '../../../../agent-chat/src/i18n';
import { installPlatformYunaShell } from '../../../../agent-chat/src/shell/platformYunaShell';
import { LocalLlmContent } from './content/LocalLlmContent';
import { LocalLlmControllerProvider } from './context/LocalLlmControllerContext';
import { LocalLlmLanguageSync } from './i18n/LocalLlmLanguageSync';

// info 本地模型独立窗口不在 YunaWorkspace 路由内，这里补装平台真壳桥，供窗口操作 / 拖动通道使用
installPlatformYunaShell();

// 本地 LLM 管理页
export function LocalLlmPage(): ReactElement {
  return (
    <I18nProvider>
      <LocalLlmLanguageSync />
      <LocalLlmControllerProvider>
        <LocalLlmContent />
      </LocalLlmControllerProvider>
    </I18nProvider>
  );
}

// 供路由按默认导出挂载
export default LocalLlmPage;
