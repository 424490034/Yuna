// info SiblingsContext — 多模型节点 Context
// info 管理 siblingsMap（同 siblingsGroupId 的消息映射）和 activeNode 切换
// info 对标 cherry-studio 的 SiblingsProvider

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { YuanUIMessage } from '../types/message';

// info Siblings Context 值类型
export interface SiblingsValue {
  // info 兄弟组映射（siblingsGroupId → 同组兄弟消息列表）
  siblingsMap: Record<string, YuanUIMessage[]>;
  // info 当前活跃消息 ID
  activeMessageId: string | null;
  // info 切换活跃消息
  setActiveMessageId: (messageId: string) => void;
  // info 标记为有用的消息 ID
  usefulMessageId: string | null;
  // info 设置有用消息
  setUsefulMessageId: (messageId: string) => void;
  // info 清除有用标记
  clearUsefulMessageId: () => void;
}

// info 默认值
const defaultSiblingsValue: SiblingsValue = {
  siblingsMap: {},
  activeMessageId: null,
  setActiveMessageId: () => {},
  usefulMessageId: null,
  setUsefulMessageId: () => {},
  clearUsefulMessageId: () => {},
};

// info 创建 Context
const SiblingsContext = createContext<SiblingsValue>(defaultSiblingsValue);

// info SiblingsProvider Props
interface SiblingsProviderProps {
  // info 子组件
  children: React.ReactNode;
  // info uiMessages（全部消息列表，用于构建 siblingsMap）
  uiMessages: YuanUIMessage[];
}

/**
 * SiblingsProvider — 多模型节点管理 Context。
 *
 * 从 uiMessages 构建 siblingsMap（siblingsGroupId → 同组兄弟消息），
 * 管理 activeMessageId（用户选择的模型节点）和 usefulMessageId（标记有用）。
 */
export const SiblingsProvider: React.FC<SiblingsProviderProps> = ({
  children,
  uiMessages,
}) => {
  // info 当前活跃消息 ID
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);

  // info 标记为有用的消息 ID
  const [usefulMessageId, setUsefulMessageIdState] = useState<string | null>(null);

  // info 设置有用消息
  const setUsefulMessageId = useCallback((messageId: string) => {
    setUsefulMessageIdState(messageId);
  }, []);

  // info 清除有用标记
  const clearUsefulMessageId = useCallback(() => {
    setUsefulMessageIdState(null);
  }, []);

  // info 构建 siblingsMap：siblingsGroupId → 同组消息列表
  const siblingsMap = useMemo<Record<string, YuanUIMessage[]>>(() => {
    const map: Record<string, YuanUIMessage[]> = {};
    for (const msg of uiMessages) {
      const sgId = msg.metadata.siblingsGroupId;
      if (sgId !== undefined && sgId !== null) {
        const key = String(sgId);
        if (!map[key]) {
          map[key] = [];
        }
        map[key].push(msg);
      }
    }
    return map;
  }, [uiMessages]);

  // info 稳定 value 引用
  const value = useMemo<SiblingsValue>(
    () => ({
      siblingsMap,
      activeMessageId,
      setActiveMessageId,
      usefulMessageId,
      setUsefulMessageId,
      clearUsefulMessageId,
    }),
    [siblingsMap, activeMessageId, usefulMessageId, setUsefulMessageId, clearUsefulMessageId],
  );

  return (
    <SiblingsContext.Provider value={value}>
      {children}
    </SiblingsContext.Provider>
  );
};

/**
 * 获取 Siblings 上下文。
 * 在需要兄弟消息导航或节点切换的组件中使用。
 */
export function useSiblings(): SiblingsValue {
  return useContext(SiblingsContext);
}

/**
 * 获取指定消息的兄弟消息列表。
 * 如果该消息没有 siblingsGroupId，返回空数组。
 */
export function useMessageSiblings(messageId: string): YuanUIMessage[] {
  const { siblingsMap, uiMessages } = useSiblings() as SiblingsValue & { uiMessages: YuanUIMessage[] };
  // info 从消息列表中查找该消息的 siblingsGroupId
  const msg = uiMessages.find((m) => m.id === messageId);
  if (!msg || msg.metadata.siblingsGroupId === undefined || msg.metadata.siblingsGroupId === null) {
    return [];
  }
  const key = String(msg.metadata.siblingsGroupId);
  return siblingsMap[key] ?? [];
}