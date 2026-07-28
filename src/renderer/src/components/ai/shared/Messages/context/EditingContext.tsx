// info EditingContext — 消息编辑状态上下文
// info 管理当前编辑中的消息 ID，提供 startEditing/cancelEditing/stopEditing 方法
// info 替代 XMessageList 中的本地 useState<string | null>，使编辑状态可被子组件消费
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

// info 编辑上下文值接口
export interface EditingContextValue {
  /** 当前编辑中的消息 ID，无编辑时为空 */
  editingId: string | null;
  /** 进入编辑模式 */
  startEditing: (messageId: string) => void;
  /** 取消编辑（不保存） */
  cancelEditing: () => void;
  /** 停止编辑（保存后调用） */
  stopEditing: () => void;
}

// info 默认值（未提供 Provider 时使用）
const DEFAULT_EDITING_CONTEXT: EditingContextValue = {
  editingId: null,
  startEditing: () => {},
  cancelEditing: () => {},
  stopEditing: () => {},
};

const EditingContext = createContext<EditingContextValue>(DEFAULT_EDITING_CONTEXT);

/**
 * useEditingContext — 获取当前编辑上下文。
 * 必须在 EditingProvider 内使用。
 */
export function useEditingContext(): EditingContextValue {
  return useContext(EditingContext);
}

// info EditingProvider Props
export interface EditingProviderProps {
  children: React.ReactNode;
}

/**
 * EditingProvider — 提供消息编辑状态给子树。
 *
 * 用法：
 * ```tsx
 * <EditingProvider>
 *   <XMessageList ... />
 * </EditingProvider>
 * ```
 */
export const EditingProvider: React.FC<EditingProviderProps> = ({ children }) => {
  const [editingId, setEditingId] = useState<string | null>(null);

  const startEditing = useCallback((messageId: string) => {
    setEditingId(messageId);
  }, []);

  const cancelEditing = useCallback(() => {
    setEditingId(null);
  }, []);

  const stopEditing = useCallback(() => {
    setEditingId(null);
  }, []);

  const value = useMemo<EditingContextValue>(
    () => ({ editingId, startEditing, cancelEditing, stopEditing }),
    [editingId, startEditing, cancelEditing, stopEditing],
  );

  return <EditingContext.Provider value={value}>{children}</EditingContext.Provider>;
};