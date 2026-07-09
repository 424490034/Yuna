// info RefreshContext — 刷新触发 Context
// info 提供统一的 refresh() 方法，写入操作完成后触发消息列表重新验证
// info 对标 cherry-studio 的 RefreshProvider

import React, { createContext, useCallback, useContext, useMemo } from 'react';
import type { YuanUIMessage } from '../types/message';

// info 刷新 Context 值类型
export interface RefreshValue {
  // info 触发消息列表刷新（SWR revalidate）
  refresh: () => Promise<YuanUIMessage[]>;
}

// info 默认值：空的 async 函数
const defaultRefreshValue: RefreshValue = {
  refresh: async () => [],
};

// info 创建 Context
const RefreshContext = createContext<RefreshValue>(defaultRefreshValue);

// info RefreshProvider Props
interface RefreshProviderProps {
  // info 子组件
  children: React.ReactNode;
  // info 由 useTopicMessages 提供的 refresh 函数
  onRefresh: () => Promise<YuanUIMessage[]>;
}

/**
 * RefreshProvider — 刷新触发 Context。
 *
 * 包装 useTopicMessages 的 refresh() 方法，
 * 供 ChatOverrides 中的删除/编辑操作在需要时触发。
 */
export const RefreshProvider: React.FC<RefreshProviderProps> = ({
  children,
  onRefresh,
}) => {
  // info 稳定引用
  const value = useMemo<RefreshValue>(
    () => ({ refresh: onRefresh }),
    [onRefresh],
  );

  return (
    <RefreshContext.Provider value={value}>
      {children}
    </RefreshContext.Provider>
  );
};

/**
 * 获取刷新函数。
 * 通常在 ChatOverrides 或 Inputbar 中使用，
 * 执行写入操作后调用 refresh() 使 SWR 重新验证。
 */
export function useRefresh(): () => Promise<YuanUIMessage[]> {
  const { refresh } = useContext(RefreshContext);
  return useCallback(() => refresh(), [refresh]);
}