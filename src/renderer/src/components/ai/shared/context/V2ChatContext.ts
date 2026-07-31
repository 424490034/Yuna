/**
 * V2 聊天写侧 Context。
 *
 * 由 V2ChatContent 持有，将发送 / 删除 / 编辑等操作打包为
 * V2ChatOverrides，通过 React Context 向下传递。子组件使用
 * useV2Chat() 获取操作句柄。
 *   - regenerate / resend：重新生成 / 重发消息
 *   - deleteMessage / deleteMessageGroup：删除单条 / 组消息
 *   - pause：停止当前生成
 *   - refresh：刷新消息列表
 *   - editMessage：编辑消息内容
 *   - clearTopicMessages：清空话题消息
 */

import { createContext, useContext } from 'react';

/** V2 聊天覆盖操作接口 */
export interface V2ChatOverrides {
  /** 重新生成指定消息的回复（默认最后一条 assistant 消息） */
  regenerate: (messageId?: string) => Promise<void>;
  /** 重发指定用户消息（默认最后一条 user 消息） */
  resend: (messageId?: string) => Promise<void>;
  /** 切换活跃分支 */
  setActiveBranch?: (throughNodeId: string) => Promise<void>;
  /** 删除单条消息 */
  deleteMessage: (id: string) => Promise<void>;
  /** 删除消息组（消息及其后续子消息） */
  deleteMessageGroup: (id: string) => Promise<void>;
  /** 停止当前流式生成 */
  pause: () => void;
  /** 刷新话题消息列表 */
  refresh: () => Promise<unknown>;
  /** 编辑消息 parts 内容 */
  editMessage: (messageId: string, newContent: string) => Promise<void>;
  /** 清空话题全部消息 */
  clearTopicMessages: () => Promise<void>;
}

/** V2 Chat 操作上下文 */
export const V2ChatOverridesContext = createContext<V2ChatOverrides | null>(null);

/** V2 Chat 操作 Provider */
export const V2ChatOverridesProvider = V2ChatOverridesContext.Provider;

/**
 * 获取 V2 Chat 写侧操作句柄。
 *
 * 在 V2ChatOverridesProvider 外返回 null — 调用方需要值的
 * 应提前返回或抛出。
 */
export function useV2Chat(): V2ChatOverrides | null {
  return useContext(V2ChatOverridesContext);
}