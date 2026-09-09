import { app, WebContents } from 'electron';
import { WebViewType, WindowOpenDisposition } from './types';
import {
  parseWebViewType,
  handleEdgeNewWindow,
  handleGeneralNewWindow,
  handleConsoleNewWindow,
} from './handlers';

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
      // info async 独立浏览器窗口内的 webview：外链新窗口转发给浏览器 surface 自行开标签
      const hostWebContents = contents.hostWebContents;
      if (hostWebContents && !hostWebContents.isDestroyed()) {
        // info Google 登录 URL 优先强拦截：经系统浏览器打开（嵌入式登录被 Google 拒绝），
        // info 不再转发 surface 开内嵌标签；渲染层经 googleLoginExternal 通道收到 notice
        void import('../routerWin/ide/yunaAppWindow').then(({ isYunaBrowserEmbedder }) => {
          if (isYunaBrowserEmbedder(hostWebContents.id)) {
            void import('../routerWin/ide/googleLoginPolicy').then(({ handleGoogleLoginWindowOpen }) => {
              if (handleGoogleLoginWindowOpen(contents, url).handled) {
                return;
              }
              hostWebContents.send('yuna-shell:browserNewWindow', { url, disposition });
            });
          }
        });
      }

      const userAgent = contents.getUserAgent();
      const webViewType = parseWebViewType(userAgent);

      switch (webViewType) {
        case WebViewType.EDGE_BROWSER:
          // Edge 浏览器：拦截新窗口，在新标签页打开
          handleEdgeNewWindow(contents, url, disposition as WindowOpenDisposition);
          break;

        case WebViewType.GENERAL:
          // 通用 WebView：拦截新窗口，在当前页面打开
          handleGeneralNewWindow(contents, url);
          break;

        case WebViewType.CONSOLE:
          // 控制台 WebView：在外部浏览器打开
          handleConsoleNewWindow(url);
          break;

        default:
          // eslint-disable-next-line no-console
          console.warn('[WebView] 未识别的 WebView 类型:', userAgent);
          break;
      }

      return { action: 'deny' };
    });
  });
}
