import { app, session, WebContents } from 'electron';
import { WebViewType, WindowOpenDisposition } from './types';
import {
  handleEdgeNewWindow,
  handleConsoleNewWindow,
} from './handlers';
import { handleGoogleLoginWindowOpen } from '../routerWin/ide/googleLoginPolicy';

// info Edge 浏览器 guest 会话分区（与 edgeWebViewHost 的 EDGE_GUEST_PARTITION 保持一致）
const EDGE_BROWSER_PARTITION = 'persist:edge-browser';

/**
 * 初始化 WebView 监听器
 * 监听 web-contents-created 事件，为所有 webview 统一设置窗口打开处理器
 * 类型判定按会话分区执行，不依赖 UA 后缀（webview UA 已统一为纯 Chrome 指纹）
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

      // info 浏览器 surface（General/未识别 UA）：与主窗口处理方法一致，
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

/** 按会话分区判定 webview 类型（UA 已改为纯 Chrome 指纹，不再携带类型后缀） */
function webViewTypeIs(contents: WebContents, expected: WebViewType): boolean {
  // info 仅 Edge 有独立分区标识；CONSOLE 标识已废弃、通用 webview 无需识别，一律走兜底分支
  if (expected !== WebViewType.EDGE_BROWSER) {
    return false;
  }
  try {
    // info 同分区的 session 对象进程内唯一，身份比对即可判定
    return contents.session === session.fromPartition(EDGE_BROWSER_PARTITION);
  } catch {
    return false;
  }
}
