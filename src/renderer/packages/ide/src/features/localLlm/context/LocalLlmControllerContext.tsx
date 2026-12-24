/**
 * 本地 LLM 管理页的控制器上下文。
 *
 * 根页面只挂载 Provider 与 Content，Content 及以下组件通过上下文读取控制器。
 */
import { createContext, useContext, type ReactElement, type ReactNode } from 'react';
import {
  useLocalLlmController,
  type LocalLlmController,
} from '../hooks/useLocalLlmController';

// 控制器上下文，未挂载 Provider 时为 null
const LocalLlmControllerContext = createContext<LocalLlmController | null>(null);

// 控制器上下文 Provider 的属性
interface LocalLlmControllerProviderProps {
  // 子树内容
  children: ReactNode;
}

// 挂载控制器并向下提供
export function LocalLlmControllerProvider({
  children,
}: LocalLlmControllerProviderProps): ReactElement {
  // 创建本页唯一的控制器实例
  const controller = useLocalLlmController();
  return (
    <LocalLlmControllerContext.Provider value={controller}>
      {children}
    </LocalLlmControllerContext.Provider>
  );
}

// 读取当前页控制器，缺失 Provider 时显式报错
export function useLocalLlmControllerContext(): LocalLlmController {
  // 从上下文取控制器
  const controller = useContext(LocalLlmControllerContext);
  if (!controller) {
    throw new Error('LocalLlmControllerProvider is required');
  }
  return controller;
}
