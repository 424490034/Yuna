/**
 * ChatContext — 多选模式上下文。
 *
 * 管理消息多选模式的状态：进入/退出多选、选中/取消选中消息、
 * 批量删除已选消息、复制/保存选中消息。
 * 增强版：添加复制/保存选中操作方法。
 */

import { createContext, useContext, useState, useMemo, useCallback, type JSX } from 'react';
import type { ReactNode } from 'react';
import type { YuanUIMessage } from '../types/message';
import type { YuanMessagePart } from '../types/parts';
// info 主题化反馈实例（modal/message 跟随局部主题，避免静态调用逃逸 Provider）
import { useAiSharedStatic } from '../providers/useAiSharedStatic';
import {
  getSelectedMessagesPlainText,
  createSelectedMessageExportViews,
} from '../Messages/utils/messageSelection';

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
  // info 复制选中消息为纯文本（调用侧提供 messages 和 partsByMessageId）
  copySelectedMessages: (
    messages: readonly YuanUIMessage[],
    partsByMessageId: Record<string, YuanMessagePart[]>,
  ) => Promise<void>;
  // info 保存选中消息为 Markdown 文件（调用侧提供 messages 和 partsByMessageId）
  saveSelectedMessages: (
    messages: readonly YuanUIMessage[],
    partsByMessageId: Record<string, YuanMessagePart[]>,
  ) => Promise<void>;
}

// info ChatContext
const ChatReactContext = createContext<(ChatContextValue & ChatContextActions) | null>(null);

// info ChatContextProvider Props
interface ChatContextProviderProps {
  children: ReactNode;
}

/**
 * ChatContextProvider — 多选模式状态管理。
 * 增强版：添加复制/保存选中操作方法。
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

  // info 主题化反馈实例（跟随局部主题）
  const { modal, message } = useAiSharedStatic();

  // info 删除已选消息
  const deleteSelectedMessages = useCallback(
    async (deleteFn: (ids: string[]) => Promise<void>) => {
      if (selectedIds.size === 0 || !deleteFn) return;

      // info 确认弹窗
      const confirmed = await new Promise<boolean>((resolve) => {
        modal.confirm({
          title: '确认删除',
          content: `确定要删除选中的 ${selectedIds.size} 条消息吗？此操作不可撤销。`,
          okButtonProps: { danger: true },
          okText: '删除',
          cancelText: '取消',
          centered: true,
          onOk: () => resolve(true),
          onCancel: () => resolve(false),
        });
      });
      if (!confirmed) return;

      const ids = [...selectedIds];
      await deleteFn(ids);
      message.success('删除成功');
      exitMultiSelectMode();
    },
    [selectedIds, exitMultiSelectMode, modal, message],
  );

  // info 复制选中消息为纯文本
  const copySelectedMessages = useCallback(
    async (
      messages: readonly YuanUIMessage[],
      partsByMessageId: Record<string, YuanMessagePart[]>,
    ) => {
      if (selectedIds.size === 0) return;

      const ids = [...selectedIds];
      const plainText = getSelectedMessagesPlainText(ids, messages, partsByMessageId);
      if (!plainText) {
        message.warning('选中的消息没有可复制的内容');
        return;
      }

      try {
        await navigator.clipboard.writeText(plainText);
        message.success('已复制到剪贴板');
        exitMultiSelectMode();
      } catch {
        message.error('复制失败');
      }
    },
    [selectedIds, exitMultiSelectMode, message],
  );

  // info 保存选中消息为 Markdown 文件
  const saveSelectedMessages = useCallback(
    async (
      messages: readonly YuanUIMessage[],
      partsByMessageId: Record<string, YuanMessagePart[]>,
    ) => {
      if (selectedIds.size === 0) return;

      const ids = [...selectedIds];
      const exportViews = createSelectedMessageExportViews(ids, messages, partsByMessageId);
      if (exportViews.length === 0) {
        message.warning('选中的消息没有可保存的内容');
        return;
      }

      // info 生成 Markdown 内容
      const markdownContent = exportViews
        .map((view) => {
          const header = view.role === 'user' ? '## User' : '## Assistant';
          const textContent = view.parts
            .filter((p) => p.type === 'text')
            .map((p) => (p as Extract<YuanMessagePart, { type: 'text' }>).text)
            .join('\n\n');
          return `${header}\n\n${textContent}`;
        })
        .join('\n\n---\n\n');

      if (!markdownContent) {
        message.warning('选中的消息没有可保存的内容');
        return;
      }

      // info 通过 Blob 下载
      const fileName = `chat_export_${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.md`;
      const blob = new Blob([markdownContent], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);

      message.success('保存成功');
      exitMultiSelectMode();
    },
    [selectedIds, exitMultiSelectMode, message],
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
      copySelectedMessages,
      saveSelectedMessages,
    }),
    [
      isMultiSelectMode,
      selectedIds,
      enterMultiSelectMode,
      exitMultiSelectMode,
      toggleMessageSelection,
      selectedCount,
      deleteSelectedMessages,
      copySelectedMessages,
      saveSelectedMessages,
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