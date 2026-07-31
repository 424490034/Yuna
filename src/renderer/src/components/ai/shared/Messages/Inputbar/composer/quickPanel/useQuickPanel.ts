// info useQuickPanel — 面板 Hook
// info 获取 QuickPanel Context，必须在 QuickPanelProvider 内使用
import { useContext } from 'react';
import { QuickPanelContext } from './QuickPanelProvider';
import type { QuickPanelContextType } from './types';

// info 获取面板上下文（必须在 QuickPanelProvider 内使用）
export function useQuickPanel(): QuickPanelContextType {
  const context = useContext(QuickPanelContext);
  if (!context) {
    throw new Error('useQuickPanel must be used within a QuickPanelProvider');
  }
  return context;
}

// info 获取可选面板上下文（不抛出错误，返回 null 表示无 Provider）
export function useOptionalQuickPanel(): QuickPanelContextType | null {
  return useContext(QuickPanelContext);
}