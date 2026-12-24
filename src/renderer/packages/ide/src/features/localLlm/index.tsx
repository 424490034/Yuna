/**
 * 本地 LLM 管理页入口：只组装控制器 Provider 与内容组件。
 */
import type { ReactElement } from 'react';
import { LocalLlmContent } from './content/LocalLlmContent';
import { LocalLlmControllerProvider } from './context/LocalLlmControllerContext';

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
