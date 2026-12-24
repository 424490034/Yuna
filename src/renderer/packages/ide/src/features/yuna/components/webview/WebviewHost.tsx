/**
 * WebviewHost：iframe 宿主容器。实例由服务创建，本组件只负责挂载/摘除与主题外壳。
 * iframe 宽高随容器（CSS 100%），消息错误在实例侧隔离。
 */

import { memo, useEffect, useMemo, useRef } from 'react';
import type { IdeWebviewElement } from '../../../../../../agent-chat/src/components/webview/webviewElement';

/** WebviewHost 入参 */
export interface WebviewHostProps {
  /** webview 实例 */
  webview: IdeWebviewElement;
  /** 附加类名（面板/视图承载差异） */
  className?: string;
}

/** iframe 宿主容器 */
export const WebviewHost = memo(function WebviewHost({ webview, className }: WebviewHostProps) {
  // 挂载节点引用
  const hostRef = useRef<HTMLDivElement | null>(null);
  // 合并类名
  const hostClassName = useMemo(() => `ide-webview-host${className ? ` ${className}` : ''}`, [className]);

  // 挂载/摘除 iframe（实例内容保留，切换承载不丢状态）
  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return undefined;
    }
    webview.mountTo(host, window);
    return () => {
      webview.detach();
    };
  }, [webview]);

  return <div ref={hostRef} className={hostClassName} data-webview-id={webview.id} />;
});
