// info MessagePartsContext — 消息 parts 查询 Context
// info 提供按 messageId 获取 parts 的能力

import React, { createContext, useContext, useMemo } from 'react';
import type { YuanMessagePart } from '../../../types/parts';

interface PartsContextValue {
  partsMap: Record<string, YuanMessagePart[]>;
  getParts: (messageId: string) => YuanMessagePart[];
}

const PartsContext = createContext<PartsContextValue>({
  partsMap: {},
  getParts: () => [],
});

export const PartsProvider: React.FC<{
  children: React.ReactNode;
  partsMap: Record<string, YuanMessagePart[]>;
}> = ({ children, partsMap }) => {
  const value = useMemo(
    () => ({
      partsMap,
      getParts: (messageId: string) => partsMap[messageId] || [],
    }),
    [partsMap],
  );
  return <PartsContext.Provider value={value}>{children}</PartsContext.Provider>;
};

export const useMessageParts = (messageId: string): YuanMessagePart[] => {
  const ctx = useContext(PartsContext);
  return ctx.getParts(messageId);
};