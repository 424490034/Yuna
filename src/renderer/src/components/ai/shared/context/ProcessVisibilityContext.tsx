// info ProcessVisibilityContext — 控制 MessageProcessGroup 中思考过程/工具调用显隐
import { createContext, useContext, useMemo, type ReactNode } from 'react';

// info ProcessVisibilityContext value
interface ProcessVisibilityValue {
  /** 是否显示思考过程（reasoning parts） */
  showThinking: boolean;
  /** 是否显示工具调用（tool-call parts） */
  showTools: boolean;
  /** 切换思考展示 */
  toggleThinking: () => void;
  /** 切换工具展示 */
  toggleTools: () => void;
}

const ProcessVisibilityContext = createContext<ProcessVisibilityValue>({
  showThinking: true,
  showTools: true,
  toggleThinking: () => {},
  toggleTools: () => {},
});

/** 消费 ProcessVisibilityContext */
export function useProcessVisibility(): ProcessVisibilityValue {
  return useContext(ProcessVisibilityContext);
}

/** ProcessVisibilityProvider Props */
export interface ProcessVisibilityProviderProps {
  children: ReactNode;
  showThinking: boolean;
  showTools: boolean;
  onToggleThinking: () => void;
  onToggleTools: () => void;
}

/** ProcessVisibilityProvider — 提供思考/工具调用显隐控制 */
export function ProcessVisibilityProvider({
  children,
  showThinking,
  showTools,
  onToggleThinking,
  onToggleTools,
}: ProcessVisibilityProviderProps): React.JSX.Element {
  const value = useMemo<ProcessVisibilityValue>(
    () => ({
      showThinking,
      showTools,
      toggleThinking: onToggleThinking,
      toggleTools: onToggleTools,
    }),
    [showThinking, showTools, onToggleThinking, onToggleTools],
  );

  return (
    <ProcessVisibilityContext.Provider value={value}>
      {children}
    </ProcessVisibilityContext.Provider>
  );
}