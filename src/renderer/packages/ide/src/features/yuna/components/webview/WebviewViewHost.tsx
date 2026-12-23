/**
 * WebviewViewHost：webview 视图在侧栏/辅助栏容器内的承载组件。
 * 标题、描述与徽标随视图服务变更重渲染；内容区由 iframe 宿主承载。
 */

import { memo, useMemo, useSyncExternalStore } from 'react';
import { WebviewHost } from './WebviewHost';
import type { IdeWebviewViewDescriptor } from '../../../../../../agent-chat/src/components/webview/webviewViewService';

/** WebviewViewHost 入参 */
export interface WebviewViewHostProps {
  /** 视图描述（由视图服务创建） */
  descriptor: IdeWebviewViewDescriptor;
}

/** 把官方徽标形状归一为可展示文本 */
function formatBadge(badge: unknown): string | null {
  if (badge == null) {
    return null;
  }
  if (typeof badge === 'string' || typeof badge === 'number') {
    return String(badge);
  }
  if (typeof badge === 'object' && 'value' in badge) {
    const value = (badge as { value?: unknown }).value;
    return value == null ? null : String(value);
  }
  return null;
}

/** 视图内容承载 */
export const WebviewViewHost = memo(function WebviewViewHost({ descriptor }: WebviewViewHostProps) {
  // 订阅描述变更（标题/描述/徽标）
  useSyncExternalStore(descriptor.subscribe, descriptor.getVersion, descriptor.getVersion);
  // 徽标文本
  const badgeText = useMemo(() => formatBadge(descriptor.badge), [descriptor.badge]);
  return (
    <section className="ide-webview-view" aria-label={descriptor.title}>
      <header className="ide-webview-view-header">
        <span className="ide-webview-view-title">{descriptor.title}</span>
        {descriptor.description ? (
          <span className="ide-webview-view-description">{descriptor.description}</span>
        ) : null}
        {badgeText ? <span className="ide-webview-view-badge">{badgeText}</span> : null}
      </header>
      <div className="ide-webview-view-body">
        <WebviewHost webview={descriptor.webview} />
      </div>
    </section>
  );
});
