// info ConversationComposerSlot — Composer 插槽容器组件
// info 包装 ComposerContextProvider 和 ComposerCore，管理覆盖层上下文
// info 基于 Cherry Studio ConversationComposerSlot.tsx 设计迁移

import type React from 'react';
import type { ReactNode } from 'react';

import { ComposerContextProvider, type ComposerContextValue } from './ComposerContext';
import ComposerCore from './ComposerCore';

// info ConversationComposerSlot 属性
export interface ConversationComposerSlotProps {
  // info Composer 上下文值
  composerContext?: ComposerContextValue;
  // info 降级内容（主 Composer 节点）
  fallback?: ReactNode;
}

// info 空 Composer 上下文默认值
const emptyComposerContext: ComposerContextValue = {};

// info ConversationComposerSlot 组件
export default function ConversationComposerSlot({
  composerContext = emptyComposerContext,
  fallback,
}: ConversationComposerSlotProps): React.ReactElement | null {
  // info 无降级内容时不渲染
  if (!fallback) return null;

  return (
    <ComposerContextProvider value={composerContext}>
      <ComposerCore fallback={fallback} />
    </ComposerContextProvider>
  );
}