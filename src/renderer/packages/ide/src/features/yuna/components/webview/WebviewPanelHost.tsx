/**
 * WebviewPanelHost：webview 面板在编辑器 tab 内的承载组件。
 * 标题与关闭由 tab 条提供，本组件只渲染内容区，避免重复标题。
 */

import { memo, useMemo } from 'react';
import { WebviewHost } from './WebviewHost';
import type { IdeWebviewElement } from '../../../../../../agent-chat/src/components/webview/webviewElement';

/** WebviewPanelHost 入参 */
export interface WebviewPanelHostProps {
  /** webview 实例 */
  webview: IdeWebviewElement;
  /** 面板标题（无障碍标签） */
  title?: string;
}

/** 面板内容承载 */
export const WebviewPanelHost = memo(function WebviewPanelHost({ webview, title }: WebviewPanelHostProps) {
  // 无障碍标签（缺省通用文案）
  const ariaLabel = useMemo(() => title ?? 'webview panel', [title]);
  return (
    <section className="ide-webview-panel" aria-label={ariaLabel}>
      <div className="ide-webview-panel-body">
        <WebviewHost webview={webview} />
      </div>
    </section>
  );
});
