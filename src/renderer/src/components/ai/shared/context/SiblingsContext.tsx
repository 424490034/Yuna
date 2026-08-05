// info SiblingsContext — 多模型节点 Context
// info 管理 siblingsMap（messageId → 同组兄弟消息列表）和 activeNode 切换
// info 用户消息按 siblingsGroupId 分组，assistant 消息按 (siblingsGroupId, modelId) 分组

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import type { YuanUIMessage } from '../types/message';

// info Siblings Context 值类型
export interface SiblingsValue {
  // info 兄弟组映射（messageId → 同组兄弟消息列表，仅 >= 2 成员的组）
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
 * 从 uiMessages 构建 siblingsMap（messageId → 同组兄弟消息），
 * 管理 activeMessageId（用户选择的模型节点）和 usefulMessageId（标记有用）。
 *
 * 分组规则（对齐 buildSiblingsMap）：
 * - 用户消息：按 siblingsGroupId 分组
 * - assistant 消息：按 (siblingsGroupId, modelId) 分组
 * - 仅 >= 2 个成员的组加入映射
 * - 最终索引 key = messageId
 */
export const SiblingsProvider: React.FC<SiblingsProviderProps> = ({
  children,
  uiMessages,
}) => {
  // info 当前活跃消息 ID
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);

  // info 标记为有用的消息 ID
  const [usefulMessageId, setUsefulMessageIdState] = useState<string | null>(
    null,
  );

  // info 设置有用消息
  const setUsefulMessageId = useCallback((messageId: string) => {
    setUsefulMessageIdState(messageId);
  }, []);

  // info 清除有用标记
  const clearUsefulMessageId = useCallback(() => {
    setUsefulMessageIdState(null);
  }, []);

  // info 构建 siblingsMap：messageId → 同组兄弟消息列表
  const siblingsMap = useMemo<Record<string, YuanUIMessage[]>>(() => {
    // 临时分组容器
    const groupMap = new Map<string, YuanUIMessage[]>();

    for (const msg of uiMessages) {
      const sgId = msg.metadata?.siblingsGroupId;
      if (sgId === undefined || sgId === null) continue;

      const sgKey = String(sgId);
      // 用户消息：按 siblingsGroupId 分组
      if (msg.role === 'user') {
        const key = `user:${sgKey}`;
        if (!groupMap.has(key)) groupMap.set(key, []);
        groupMap.get(key)!.push(msg);
      }
      // assistant 消息：按 (siblingsGroupId, modelId) 分组
      else if (msg.role === 'assistant') {
        const modelKey = msg.metadata?.modelId ?? msg.id;
        const key = `assistant:${sgKey}:${modelKey}`;
        if (!groupMap.has(key)) groupMap.set(key, []);
        groupMap.get(key)!.push(msg);
      }
    }

    // 过滤掉只有 1 个成员的组（不需要导航器）
    for (const [key, group] of groupMap) {
      if (group.length < 2) {
        groupMap.delete(key);
      }
    }

    // 构建按 messageId 索引的映射
    const indexedMap: Record<string, YuanUIMessage[]> = {};
    for (const group of groupMap.values()) {
      // 按 createdAt 排序
      group.sort((a, b) => a.createdAt - b.createdAt);
      for (const member of group) {
        indexedMap[member.id] = group;
      }
    }

    return indexedMap;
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
    [
      siblingsMap,
      activeMessageId,
      usefulMessageId,
      setUsefulMessageId,
      clearUsefulMessageId,
    ],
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
 * 如果该消息没有兄弟组，返回空数组。
 */
export function useMessageSiblings(messageId: string): YuanUIMessage[] {
  const { siblingsMap } = useSiblings();
  return siblingsMap[messageId] ?? [];
}
