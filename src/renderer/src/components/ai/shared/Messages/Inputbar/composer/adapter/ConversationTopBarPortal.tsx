import React, { type ReactNode } from 'react';

interface ConversationTopBarPortalProps {
  children?: ReactNode;
}

// info 顶栏 portal 占位组件
// info 本项目未启用独立顶栏容器，children 直接渲染在调用处（等效普通 Fragment）
// info 保留该接口是为了对齐 ChatComposer/AgentComposer 中来自原版的顶栏挂载点
export function ConversationTopBarPortal({ children }: ConversationTopBarPortalProps): React.ReactElement | null {
  return <>{children}</>;
}
