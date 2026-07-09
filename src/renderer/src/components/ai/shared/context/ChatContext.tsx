/**
 * ChatContext — 多选模式上下文。
 *
 * 管理消息多选模式的状态：进入/退出多选、选中/取消选中消息、
 * 批量删除已选消息。对齐 cherry-studio ChatContext（简化版，不含 SelectionBox）。
 */

import { createContext, useContext, useState, useMemo, useCallback } from 'react';
import type { ReactNode } from 'react';

// info 多选模式上下文值
export interface ChatContextValue {
  // info 是否多选模式
  isMultiSelectMode: boolean;
  // info 已选消息 ID 集合
  selectedMessageIds: Set<string>;
  // info 进入多选模式
  enterMultiSelectMode: () => void;
  // info 退出多选模式
  exitMultiSelectMode: () => void;
  // info 切换消息选中状态
  toggleMessageSelection: (id: string) => void;
  // info 已选数量
  selectedCount: number;
}

// info 多选模式操作
export interface ChatContextActions {
  // info 删除已选消息
  deleteSelectedMessages: (deleteFn: (ids: string[]) => Promise<void>) => Promise<void>;
}

// info ChatContext
const ChatReactContext = createContext<(ChatContextValue & ChatContextActions) | null>(null);

// info ChatContextProvider Props
interface ChatContextProviderProps {
  children: ReactNode;
}

/**
 * ChatContextProvider — 多选模式状态管理。
 */
export function ChatContextProvider({
  children,
}: ChatContextProviderProps): JSX.Element {
  // info 多选模式开关
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  // info 已选消息 ID 集合
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // info 进入多选模式
  const enterMultiSelectMode = useCallback(() => {
    setIsMultiSelectMode(true);
  }, []);

  // info 退出多选模式
  const exitMultiSelectMode = useCallback(() => {
    setIsMultiSelectMode(false);
    setSelectedIds(new Set());
  }, []);

  // info 切换消息选中状态
  const toggleMessageSelection = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // info 已选数量
  const selectedCount = selectedIds.size;

  // info 删除已选消息
  const deleteSelectedMessages = useCallback(
    async (deleteFn: (ids: string[]) => Promise<void>) => {
      if (selectedIds.size === 0 || !deleteFn) return;
      const ids = [...selectedIds];
      await deleteFn(ids);
      exitMultiSelectMode();
    },
    [selectedIds, exitMultiSelectMode],
  );

  // info 上下文值
  const value = useMemo<ChatContextValue & ChatContextActions>(
    () => ({
      isMultiSelectMode,
      selectedMessageIds: selectedIds,
      enterMultiSelectMode,
      exitMultiSelectMode,
      toggleMessageSelection,
      selectedCount,
      deleteSelectedMessages,
    }),
    [
      isMultiSelectMode,
      selectedIds,
      enterMultiSelectMode,
      exitMultiSelectMode,
      toggleMessageSelection,
      selectedCount,
      deleteSelectedMessages,
    ],
  );

  return (
    <ChatReactContext.Provider value={value}>{children}</ChatReactContext.Provider>
  );
}

/**
 * useChatContext — 获取多选模式上下文。
 *
 * 在 ChatContextProvider 外部调用返回 null。
 */
export function useChatContext(): (ChatContextValue & ChatContextActions) | null {
  return useContext(ChatReactContext);
}