import { app, WebContents } from 'electron';
import { WebViewType, WindowOpenDisposition } from './types';
import {
  parseWebViewType,
  handleEdgeNewWindow,
  handleConsoleNewWindow,
} from './handlers';
import { handleGoogleLoginWindowOpen } from '../routerWin/ide/googleLoginPolicy';

/**
 * 初始化 WebView 监听器
 * 监听 web-contents-created 事件，为所有 webview 统一设置窗口打开处理器
 * UA 类型判断延迟到 setWindowOpenHandler 回调触发时执行，确保自定义 UA 已生效
 */
export function initializeWebViewListener(): void {
  app.on('web-contents-created', (_event, contents: WebContents) => {
    // 仅处理 webview 类型
    if (contents.getType() !== 'webview') {
      return;
    }

    // 统一设置窗口打开处理器
    // 在回调触发时（页面已导航）再判断 UA 类型，确保自定义 UserAgent 已生效
    contents.setWindowOpenHandler(({ url, disposition }) => {
      // info Google 登录 URL 优先强拦截（任何 webview 场景一致）：经系统浏览器打开
      // （嵌入式登录被 Google 拒绝），渲染层经 googleLoginExternal 通道收到 notice
      if (handleGoogleLoginWindowOpen(contents, url).handled) {
        return { action: 'deny' };
      }

      // info Edge 专用 webview：保留既有标签语义（edge:new-tab-request 由宿主标签管理消费）
      if (webViewTypeIs(contents, WebViewType.EDGE_BROWSER)) {
        handleEdgeNewWindow(contents, url, disposition as WindowOpenDisposition);
        return { action: 'deny' };
      }

      // info 控制台 webview：外开系统浏览器
      if (webViewTypeIs(contents, WebViewType.CONSOLE)) {
        handleConsoleNewWindow(url);
        return { action: 'deny' };
      }

      // info 浏览器 surface（General/未识别 UA）：对齐 main.ts 主窗口处理方法，
      // 转发给宿主渲染层由 openInNewTab 开新 tab（allowpopups 生效后 guest 弹窗会
      // 进入本 handler，此前静默 deny 导致点击开新 tab 无反应）
      const hostWebContents = contents.hostWebContents;
      if (hostWebContents) {
        hostWebContents.send('yuna-shell:browserNewWindow', {
          url,
          disposition,
        });
      }
      return { action: 'deny' };
    });
  });
}

/** 按当前 UA 延迟判定 webview 类型（回调触发时自定义 UA 已生效） */
function webViewTypeIs(contents: WebContents, expected: WebViewType): boolean {
  return parseWebViewType(contents.getUserAgent()) === expected;
}
