// info ConversationComposerStage — Composer 舞台布局组件
// info 包装 ComposerDockTransitionFrame，处理停靠位置逻辑
// info 基于 Cherry Studio ConversationComposerStage.tsx 设计迁移

import type React from 'react';
import type { ReactNode } from 'react';

import ComposerDockTransitionFrame, { type ComposerDockPlacement } from './ComposerDockTransitionFrame';

// info Composer 停靠位置类型
export type ConversationComposerPlacement = ComposerDockPlacement;

// info ConversationComposerStage 属性
interface ConversationComposerStageProps {
  // info 停靠位置
  placement: ConversationComposerPlacement;
  // info 主内容区（消息列表）
  main: ReactNode;
  // info Composer 输入栏
  composer: ReactNode;
  // info 覆盖层内容
  overlay?: ReactNode;
  // info 是否提升 Composer 层级
  composerElevated?: boolean;
  // info 主内容区是否可见
  mainVisible?: boolean;
}

// info ConversationComposerStage 组件
export default function ConversationComposerStage({
  placement,
  main,
  composer,
  overlay,
  composerElevated,
  mainVisible,
}: ConversationComposerStageProps): React.ReactElement {
  // info 判断是否停靠模式
  const isDocked = placement === 'docked';
  // info 停靠模式下主内容区默认可见
  const resolvedMainVisible = mainVisible ?? isDocked;

  return (
    <ComposerDockTransitionFrame
      placement={placement}
      main={main}
      composer={composer}
      mainVisible={resolvedMainVisible}
      overlay={overlay}
      composerElevated={composerElevated}
    />
  );
}