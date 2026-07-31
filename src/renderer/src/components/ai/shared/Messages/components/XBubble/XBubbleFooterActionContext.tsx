// info XBubbleFooterActionContext — 提供 XBubbleFooter 所有操作回调的 Context
// info 避免通过 props 层层传递，减少 XBubble/XBubbleFooter 的 props 膨胀
import React, { createContext, useContext, useMemo } from 'react';
import type { YuanUIMessage } from '../../../types/message';

/** XBubbleFooter 操作回调接口 */
export interface XBubbleFooterActions {
  /** 复制消息内容 */
  onCopy?: (message: YuanUIMessage) => void;
  /** 重新生成 */
  onRegenerate?: (message: YuanUIMessage) => void;
  /** 编辑消息（进入编辑模式） */
  onEdit?: (message: YuanUIMessage) => void;
  /** 删除消息 */
  onDelete?: (message: YuanUIMessage) => void;
  /** 暂停生成 */
  onPause?: (message: YuanUIMessage) => void;
  /** 自定义操作（点击非内置 key 时触发） */
  onCustomAction?: (actionKey: string, message: YuanUIMessage) => void;
  /** 新建分支（SiblingNavigator 的 + 按钮，映射到 regenerate） */
  onNewBranch?: (messageId: string) => void;
}

// info 创建 Context（默认空对象，未提供 Provider 时各回调不做任何操作）
const XBubbleFooterActionContext = createContext<XBubbleFooterActions>({});

/**
 * 使用 XBubbleFooter 操作回调。
 * 未包裹 Provider 时返回空对象，各回调调用无副作用。
 */
export function useXBubbleFooterActions(): XBubbleFooterActions {
  return useContext(XBubbleFooterActionContext);
}

/** XBubbleFooterActionProvider Props */
export interface XBubbleFooterActionProviderProps {
  /** 操作回调集合 */
  actions: XBubbleFooterActions;
  /** 子组件 */
  children: React.ReactNode;
}

/**
 * XBubbleFooterActionProvider — 提供操作回调给子树。
 * 子组件通过 useXBubbleFooterActions() 获取回调。
 */
export const XBubbleFooterActionProvider: React.FC<XBubbleFooterActionProviderProps> = ({
  actions,
  children,
}) => {
  // info 使用 useMemo 稳定引用，避免不必要的子组件重渲染
  const value = useMemo(() => actions, [actions]);
  return (
    <XBubbleFooterActionContext.Provider value={value}>
      {children}
    </XBubbleFooterActionContext.Provider>
  );
};