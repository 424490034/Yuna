// info PartsContext — 渲染数据 Context
// info 向组件树提供 mergedPartsMap（DB parts + overlay parts 合并结果）
// info PartsRenderer 等下游组件通过 usePartsMap / useMessageParts 消费

import React, { createContext, useContext, useMemo } from 'react';
import type { YuanMessagePart } from '../types/parts';

// info Parts 上下文值类型
export interface PartsValue {
  // info 消息 ID → 合并后的 parts 数组
  partsMap: Record<string, YuanMessagePart[]>;
  // info 消息 ID → 是否正在流式输出
  isStreaming: Record<string, boolean>;
}

// info 默认值：空映射
const defaultPartsValue: PartsValue = {
  partsMap: {},
  isStreaming: {},
};

// info 创建 Context
const PartsContext = createContext<PartsValue>(defaultPartsValue);

// info PartsProvider Props
interface PartsProviderProps {
  // info 子组件
  children: React.ReactNode;
  // info mergedPartsMap（由 useV2RenderingPipeline 计算产出）
  partsMap: Record<string, YuanMessagePart[]>;
  // info 流式状态映射
  isStreaming: Record<string, boolean>;
}

/**
 * PartsProvider — 提供渲染数据 Context。
 *
 * 从 useV2RenderingPipeline 接收 mergedPartsMap 和 isStreaming 映射，
 * 通过 Context 向组件树分发，避免深层 prop drilling。
 */
export const PartsProvider: React.FC<PartsProviderProps> = ({
  children,
  partsMap,
  isStreaming,
}) => {
  // info 用 useMemo 稳定 value 引用（仅依赖变化时重建）
  const value = useMemo<PartsValue>(
    () => ({ partsMap, isStreaming }),
    [partsMap, isStreaming],
  );

  return (
    <PartsContext.Provider value={value}>
      {children}
    </PartsContext.Provider>
  );
};

/**
 * 获取完整的 partsMap（所有消息的合并 parts 映射）。
 * 在 PartsRenderer 或上层编排组件中使用。
 */
export function usePartsMap(): Record<string, YuanMessagePart[]> {
  const { partsMap } = useContext(PartsContext);
  return partsMap;
}

/**
 * 获取指定消息的合并 parts。
 * 如果消息 ID 不在映射中，返回 undefined。
 * 在各 Block 组件中使用，替代直接从 props 读取。
 */
export function useMessageParts(messageId: string): YuanMessagePart[] | undefined {
  const { partsMap } = useContext(PartsContext);
  return partsMap[messageId];
}

/**
 * 检查指定消息是否正在流式输出。
 */
export function useIsMessageStreaming(messageId: string): boolean {
  const { isStreaming } = useContext(PartsContext);
  return isStreaming[messageId] ?? false;
}