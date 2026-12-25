/**
 * 本地 LLM 管理页入口：只组装控制器 Provider 与内容组件。
 */
import type { ReactElement } from 'react';
import { installPlatformYunaShell } from '../../../../agent-chat/src/shell/platformYunaShell';
import { LocalLlmContent } from './content/LocalLlmContent';
import { LocalLlmControllerProvider } from './context/LocalLlmControllerContext';

// info 本地模型独立窗口不在 YunaWorkspace 路由内，这里补装平台真壳桥，供窗口操作 / 拖动通道使用
installPlatformYunaShell();

// 本地 LLM 管理页
export function LocalLlmPage(): ReactElement {
  return (
    <LocalLlmControllerProvider>
      <LocalLlmContent />
    </LocalLlmControllerProvider>
  );
}

// 供路由按默认导出挂载
export default LocalLlmPage;
