// info ChatOverridesContext — 写入操作 Context（独立版，context/ 目录）
// info 与 hooks/useV2ChatContext.tsx 中的 ChatOverridesContext 等价，
// info 此处提供一个精简版本，外部可通过 context/index.ts 统一导出
// info 对标 cherry-studio 的 ChatOverridesProvider

import { createContext, useContext } from 'react';
import type { V2ChatOverrides } from '../hooks/useV2ChatContext';

// info 创建 Context（默认 null，未提供 Provider 时返回 null）
const ChatOverridesContext = createContext<V2ChatOverrides | null>(null);

/**
 * 获取 Chat 写入操作覆盖。
 * 未包裹 Provider 时返回 null。
 */
export function useChatOverrides(): V2ChatOverrides | null {
  return useContext(ChatOverridesContext);
}

// info 重新导出 Provider 和类型（从 hooks/useV2ChatContext 复用已有实现）
export { ChatOverridesProvider } from '../hooks/useV2ChatContext';
export type { V2ChatOverrides };