// info EdgeWebView：主进程 WebContentsView 内核下的渲染层占位组件
// info 定位：本组件不再创建 <webview>，只做两件事：
// info 1) bounds 占位：容器几何变化经 edge:set-view-bounds 上报主进程，驱动原生视图 setBounds/setVisible
// info 2) 事件桥接：主进程 guest 事件（edge:guest-event）在此分发为原有的 onXxx 回调，供 Tab/标题/URL 联动
// info AI 面板依赖的 executePageAction/captureScreenshot/元素选择经 invoke 代理到主进程 webContents 执行

import React, {
  memo,
  useEffect,
  useRef,
  useState,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { NewTabRequestData } from '../../types';
import type { CapturedElement } from '../AiSidebar/types';

/**
 * EdgeWebView 组件属性
 */
interface EdgeWebViewProps {
  /** 标签页 ID */
  tabId: string;

  /** URL 地址（仅用于首帧兼容，视图加载由主进程 createEdgeView 驱动） */
  url: string;

  /** 是否激活 */
  isActive: boolean;

  /** 右侧让位宽度（px）：书签/历史等浮层打开时占位区域收窄，原生视图同步让位 */
  rightInset?: number;

  /** 标题变更事件 */
  onTitleChange?: (title: string) => void;

  /** 图标变更事件 */
  onFaviconChange?: (favicon: string) => void;

  /** 加载状态变更事件 */
  onLoadingChange?: (loading: boolean) => void;

  /** 导航状态变更事件 */
  onNavigationChange?: (canGoBack: boolean, canGoForward: boolean) => void;

  /** URL 变更事件 */
  onUrlChange?: (url: string) => void;

  /** 新标签页请求事件 */
  onNewTabRequest?: (data: NewTabRequestData) => void;

  /** 访问记录事件 */
  onRecordVisit?: (params: {
    url: string;
    title?: string;
    favicon?: string;
  }) => void;

  /** 元素选择完成事件 */
  onElementSelected?: (element: CapturedElement) => void;

  /** 元素选择取消事件 */
  onElementSelectionCancel?: () => void;

  /** 宿主级按键命令（guest 内按键经主进程转发，宿主回放进快捷键系统） */
  onKeyCommand?: (payload: GuestKeyCommand) => void;

  /** DevTools 开关状态变更 */
  onDevToolsStateChange?: (isOpen: boolean) => void;

  /** 加载失败/渲染进程崩溃（携带错误详情供错误页展示） */
  onLoadError?: (payload: GuestLoadError) => void;
}

/**
 * EdgeWebView 暴露的方法（对齐旧 webview 版接口面，消费方零改动）
 */
export interface EdgeWebViewRef {
  /** 刷新页面 */
  reload: () => void;

  /** 停止加载 */
  stop: () => void;

  /** 后退 */
  goBack: () => void;

  /** 前进 */
  goForward: () => void;

  /** 加载 URL */
  loadURL: (url: string) => void;

  /** 打开开发者工具（toggle 语义） */
  openDevTools: () => void;

  /** 页内查找（返回 requestId） */
  findInPage: (text: string) => void;

  /** 停止页内查找（保留选区） */
  stopFindInPage: () => void;

  /** 获取当前 URL */
  getURL: () => string;

  /** 获取页面标题 */
  getTitle: () => string;

  /** 启用元素选择模式 */
  enableElementSelection: () => void;

  /** 禁用元素选择模式 */
  disableElementSelection: () => void;

  /** 当前页面是否支持元素选择 */
  isElementSelectionSupported: () => boolean;

  /**
   * 执行页面操作
   * @param action 操作类型（perceive/click/type/scroll/select/hover/press/get_element_detail）
   * @param script 要注入的脚本字符串
   * @returns 脚本执行结果
   */
  executePageAction: (
    action:
      | 'perceive'
      | 'click'
      | 'type'
      | 'scroll'
      | 'select'
      | 'hover'
      | 'press'
      | 'get_element_detail'
      | 'mask'
      | 'highlight',
    script: string,
  ) => Promise<unknown>;

  /**
   * 捕获 WebView 当前可视区域截图
   * @returns 成功返回 dataUrl + 尺寸，失败返回 error + errorCode
   */
  captureScreenshot: () => Promise<WebViewScreenshotResult>;

  /**
   * 获取 WebView DOM 元素（兼容保留：原生视图路径下恒为 null）
   * @returns null
   */
  getWebviewElement: () => Element | null;

  /** 获取视图的 webContentsId */
  getWebContentsId: () => number;
}

// info WebView 截图结果（成功返回 dataUrl + 原始 Buffer + 尺寸，失败返回错误）
export type WebViewScreenshotResult =
  | {
      success: true;
      dataUrl: string;
      rawBuffer: Uint8Array;
      width: number;
      height: number;
    }
  | { success: false; error: string; errorCode: string };

// info 主进程 guest 事件负载（对齐 edgeWebViewHost 的 GuestEventPayload）
interface GuestEventPayload {
  tabId: string;
  type: string;
  data: Record<string, unknown>;
}

// info 宿主级按键命令负载（对齐 edgeWebViewHost 的 KeyCommandPayload）
export interface GuestKeyCommand {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

// info 加载失败/崩溃错误负载（对齐 edgeWebViewHost 的 ViewLastError）
export interface GuestLoadError {
  url: string;
  errorCode: number;
  errorDescription: string;
}

// info bounds 上报负载
interface ViewBoundsPayload {
  tabId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

/**
 * WebView 容器（$rightInset 驱动右侧收窄：原生视图经 bounds 上报同步让位）
 */
const WebViewWrapper = styled.div<{ $isActive: boolean; $rightInset: number }>`
  width: calc(100% - ${(props) => props.$rightInset}px);
  height: 100%;
  display: ${(props) => (props.$isActive ? 'block' : 'none')};
  position: relative;
`;

// info 错误页浮层容器（覆盖原生视图上方，加载失败/进程崩溃时展示）
const ErrorOverlay = styled.div`
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  background: ${Color.BackgroundPrimary};
`;

// info 错误图标
const ErrorIcon = styled.div`
  font-size: 48px;
  line-height: 1;
`;

// info 错误标题
const ErrorTitle = styled.div`
  font-size: 18px;
  color: ${Color.TextColor};
  font-weight: 600;
`;

// info 错误详情（错误描述 + 错误码）
const ErrorDetail = styled.div`
  font-size: 13px;
  color: ${Color.TextGray};
  max-width: 480px;
  text-align: center;
  word-break: break-all;
`;

// info 重试按钮
const RetryButton = styled.button`
  margin-top: 8px;
  padding: 8px 24px;
  border: none;
  border-radius: 4px;
  background: ${Color.Primary};
  color: ${Color.TextOnPrimary};
  font-size: 14px;
  cursor: pointer;

  &:hover {
    opacity: 0.9;
  }
`;

// info 主进程 guest 事件通道（对齐 edgeWebViewHost 的 GUEST_EVENT_CHANNEL）
const GUEST_EVENT_CHANNEL = 'edge:guest-event';

// info 元素选择消息前缀（与 AiSidebar 元素选择脚本约定一致，主进程 console-message 转发）
const ElementSelectionMessagePrefix = '__YUAN_ELEMENT_SELECTION__:';

/**
 * Edge WebView 占位组件
 * 渲染层仅保留 bounds 占位 div；视图生命周期/事件由主进程原生 WebContentsView 驱动
 */
export const EdgeWebView = memo(
  forwardRef<EdgeWebViewRef, EdgeWebViewProps>(
    (
      {
        tabId,
        isActive,
        rightInset = 0,
        onTitleChange,
        onFaviconChange,
        onLoadingChange,
        onNavigationChange,
        onUrlChange,
        onNewTabRequest,
        onRecordVisit,
        onElementSelected,
        onElementSelectionCancel,
        onKeyCommand,
        onDevToolsStateChange,
        onLoadError,
      },
      ref,
    ) => {
      const webviewContainerRef = useRef<HTMLDivElement>(null);
      // info 容器布局监听（ResizeObserver），卸载时断开避免泄漏
      const layoutObserverRef = useRef<ResizeObserver | null>(null);

      // info 回调镜像引用（避免 effect 依赖闭包过期）
      const onTitleChangeRef = useRef(onTitleChange);
      const onFaviconChangeRef = useRef(onFaviconChange);
      const onLoadingChangeRef = useRef(onLoadingChange);
      const onNavigationChangeRef = useRef(onNavigationChange);
      const onUrlChangeRef = useRef(onUrlChange);
      const onNewTabRequestRef = useRef(onNewTabRequest);
      const onRecordVisitRef = useRef(onRecordVisit);
      const onElementSelectedRef = useRef(onElementSelected);
      const onElementSelectionCancelRef = useRef(onElementSelectionCancel);
      const onKeyCommandRef = useRef(onKeyCommand);
      const onDevToolsStateChangeRef = useRef(onDevToolsStateChange);
      const onLoadErrorRef = useRef(onLoadError);

      // info 每次渲染同步回调镜像
      onTitleChangeRef.current = onTitleChange;
      onFaviconChangeRef.current = onFaviconChange;
      onLoadingChangeRef.current = onLoadingChange;
      onNavigationChangeRef.current = onNavigationChange;
      onUrlChangeRef.current = onUrlChange;
      onNewTabRequestRef.current = onNewTabRequest;
      onRecordVisitRef.current = onRecordVisit;
      onElementSelectedRef.current = onElementSelected;
      onElementSelectionCancelRef.current = onElementSelectionCancel;
      onKeyCommandRef.current = onKeyCommand;
      onDevToolsStateChangeRef.current = onDevToolsStateChange;
      onLoadErrorRef.current = onLoadError;

      // info 页面当前 URL/标题镜像（getURL/getTitle 代理返回值；guest 事件驱动更新）
      const currentUrlRef = useRef('');
      const currentTitleRef = useRef('');

      // info 当前加载错误快照（非空时渲染错误页 overlay）
      const [loadError, setLoadError] = useState<GuestLoadError | null>(null);

      // info 上报容器 bounds 与可见态（渲染层 getBoundingClientRect → 主进程 setBounds/setVisible）
      const reportViewBounds = useCallback(
        (active: boolean) => {
          const container = webviewContainerRef.current;
          if (!container) {
            return;
          }
          const rect = container.getBoundingClientRect();
          const payload: ViewBoundsPayload = {
            tabId,
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: active ? Math.round(rect.width) : 0,
            height: active ? Math.round(rect.height) : 0,
            visible: active,
          };
          window.electron?.ipcRenderer.sendMessage('edge:set-view-bounds', [
            payload,
          ]);
        },
        [tabId],
      );

      // info 挂载后首报 bounds（配合主进程 hasBeenLaidOut 门控，视图就位后显示）。
      // info UI 建 tab 时主进程视图经 edge:ui-create-tab 异步补建，首报可能早于视图创建被丢弃，
      // info 增加两次延迟兜底重发（幂等：applyBounds 重复调用无害），覆盖视图创建晚于首报的时序
      useEffect(() => {
        reportViewBounds(isActive);
        const retry1 = window.setTimeout(() => reportViewBounds(isActive), 400);
        const retry2 = window.setTimeout(() => reportViewBounds(isActive), 1200);
        const container = webviewContainerRef.current;
        if (!container || typeof ResizeObserver === 'undefined') {
          return () => {
            window.clearTimeout(retry1);
            window.clearTimeout(retry2);
          };
        }
        const observer = new ResizeObserver(() => {
          reportViewBounds(true);
        });
        observer.observe(container);
        layoutObserverRef.current = observer;
        return () => {
          window.clearTimeout(retry1);
          window.clearTimeout(retry2);
          observer.disconnect();
          layoutObserverRef.current = null;
        };
      }, [reportViewBounds, isActive]);

      // info 激活态切换时上报可见态（隐藏 tab 上报零尺寸 + visible:false）
      useEffect(() => {
        reportViewBounds(isActive);
      }, [reportViewBounds, isActive]);

      // info 卸载时通知主进程销毁原生视图（渲染层关 tab / 页面切换场景）
      useEffect(() => {
        return () => {
          window.electron?.ipcRenderer.sendMessage('edge:view-destroy', [
            tabId,
          ]);
        };
      }, [tabId]);

      // info guest 事件订阅：单一通道接收主进程转发的所有 guest 事件并分发到回调
      useEffect(() => {
        const cleanup = window.electron?.ipcRenderer.on<GuestEventPayload>(
          GUEST_EVENT_CHANNEL,
          (payload) => {
            if (!payload || payload.tabId !== tabId) {
              return;
            }
            const data = payload.data ?? {};
            switch (payload.type) {
              // info 标题/图标更新
              case 'page-title-updated': {
                const title = typeof data.title === 'string' ? data.title : '';
                if (title) {
                  currentTitleRef.current = title;
                  onTitleChangeRef.current?.(title);
                }
                break;
              }
              case 'page-favicon-updated': {
                const favicons = Array.isArray(data.favicons)
                  ? (data.favicons as string[])
                  : [];
                // info 空数组 = 跨 host 导航清空信号（主进程 will-navigate 检测 host 变化时推送）
                onFaviconChangeRef.current?.(favicons[0] ?? '');
                break;
              }
              // info 加载状态
              case 'did-start-loading':
                setLoadError(null);
                onLoadingChangeRef.current?.(true);
                break;
              case 'did-stop-loading':
                onLoadingChangeRef.current?.(false);
                break;
              case 'did-finish-load': {
                setLoadError(null);
                onLoadingChangeRef.current?.(false);
                // info 加载完成记录访问历史（主进程附带 url/title 元信息）
                onRecordVisitRef.current?.({
                  url: typeof data.url === 'string' ? data.url : currentUrlRef.current,
                  title: typeof data.title === 'string' ? data.title : undefined,
                });
                break;
              }
              case 'did-fail-load': {
                // info 加载失败不同步 URL/元信息（防 did-fail-load 回写死循环）
                onLoadingChangeRef.current?.(false);
                // info 主帧失败展示错误页（errorCode 非零时；-3 已在主进程过滤）
                const failCode = typeof data.errorCode === 'number' ? data.errorCode : 0;
                if (failCode !== 0) {
                  const failError: GuestLoadError = {
                    url: typeof data.url === 'string' ? data.url : currentUrlRef.current,
                    errorCode: failCode,
                    errorDescription:
                      typeof data.errorDescription === 'string'
                        ? data.errorDescription
                        : '加载失败',
                  };
                  setLoadError(failError);
                  onLoadErrorRef.current?.(failError);
                }
                break;
              }
              // info 导航与 URL 同步
              case 'did-navigate': {
                if (typeof data.url === 'string' && data.url) {
                  currentUrlRef.current = data.url;
                  onUrlChangeRef.current?.(data.url);
                }
                onNavigationChangeRef.current?.(
                  Boolean(data.canGoBack),
                  Boolean(data.canGoForward),
                );
                break;
              }
              case 'did-navigate-in-page': {
                if (data.isMainFrame !== false && typeof data.url === 'string' && data.url) {
                  currentUrlRef.current = data.url;
                  onUrlChangeRef.current?.(data.url);
                }
                break;
              }
              // info 弹窗拦截 → 后台开 tab
              case 'new-window': {
                const targetUrl = typeof data.url === 'string' ? data.url : '';
                if (!targetUrl) {
                  break;
                }
                onNewTabRequestRef.current?.({
                  url: targetUrl,
                  disposition:
                    typeof data.disposition === 'string' ? data.disposition : 'new-window',
                  timestamp: Date.now(),
                });
                break;
              }
              // info 元素选择消息（主进程 console-message 转发，带前缀的消息在此解析）
              case 'console-message': {
                const msg = typeof data.message === 'string' ? data.message : '';
                if (!msg.startsWith(ElementSelectionMessagePrefix)) {
                  break;
                }
                try {
                  const jsonStr = msg.slice(ElementSelectionMessagePrefix.length);
                  const parsed = JSON.parse(jsonStr) as {
                    type?: string;
                    element?: CapturedElement;
                  };
                  if (parsed.type === 'add' && parsed.element) {
                    onElementSelectedRef.current?.(parsed.element);
                  } else {
                    onElementSelectionCancelRef.current?.();
                  }
                } catch {
                  onElementSelectionCancelRef.current?.();
                }
                break;
              }
              // info 渲染进程崩溃 → 错误页（对齐 VS Code render-process-gone 错误态）
              case 'render-process-gone': {
                const crashError: GuestLoadError = {
                  url: typeof data.url === 'string' ? data.url : currentUrlRef.current,
                  errorCode:
                    typeof data.exitCode === 'number' ? data.exitCode : 0,
                  errorDescription:
                    typeof data.reason === 'string'
                      ? `渲染进程崩溃: ${data.reason}`
                      : '渲染进程崩溃',
                };
                setLoadError(crashError);
                onLoadErrorRef.current?.(crashError);
                break;
              }
              // info DevTools 开关状态（驱动宿主 UI 联动，如地址栏按钮态）
              case 'devtools-state': {
                onDevToolsStateChangeRef.current?.(Boolean(data.isDevToolsOpen));
                break;
              }
              // info guest 内按键命令 → 回放进宿主全局快捷键系统
              case 'key-command': {
                const keyPayload: GuestKeyCommand = {
                  key: typeof data.key === 'string' ? data.key : '',
                  code: typeof data.code === 'string' ? data.code : '',
                  ctrlKey: Boolean(data.ctrlKey),
                  altKey: Boolean(data.altKey),
                  metaKey: Boolean(data.metaKey),
                  shiftKey: Boolean(data.shiftKey),
                };
                if (!keyPayload.key) {
                  break;
                }
                // info 回放：派发合成 KeyboardEvent 到 document（供宿主全局快捷键 hook 捕获）
                document.dispatchEvent(
                  new KeyboardEvent('keydown', {
                    key: keyPayload.key,
                    code: keyPayload.code,
                    ctrlKey: keyPayload.ctrlKey,
                    altKey: keyPayload.altKey,
                    metaKey: keyPayload.metaKey,
                    shiftKey: keyPayload.shiftKey,
                    bubbles: true,
                    cancelable: true,
                  }),
                );
                onKeyCommandRef.current?.(keyPayload);
                break;
              }
              default:
                break;
            }
          },
        );
        return () => {
          cleanup?.();
        };
      }, [tabId]);

      // info 暴露方法给父组件（全部经 IPC 代理到主进程 webContents）
      useImperativeHandle(
        ref,
        () => ({
          reload: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'reload',
            ]);
          },
          stop: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'stop',
            ]);
          },
          goBack: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'goBack',
            ]);
          },
          goForward: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'goForward',
            ]);
          },
          loadURL: (nextUrl: string) => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'loadURL',
              nextUrl,
            ]);
          },
          openDevTools: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'toggleDevTools',
            ]);
          },
          findInPage: (text: string) => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'findInPage',
              text,
            ]);
          },
          stopFindInPage: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'stopFindInPage',
            ]);
          },
          getURL: () => currentUrlRef.current,
          getTitle: () => currentTitleRef.current,
          enableElementSelection: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'enableElementSelection',
            ]);
          },
          disableElementSelection: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'disableElementSelection',
            ]);
          },
          isElementSelectionSupported: () => {
            const currentUrl = currentUrlRef.current;
            if (!currentUrl) {
              return false;
            }
            return !/^(chrome|edge|file|about):/i.test(currentUrl);
          },
          executePageAction: async (
            _action: string,
            script: string,
          ): Promise<unknown> => {
            return window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'executeJavaScript',
              script,
            ]);
          },
          captureScreenshot: async (): Promise<WebViewScreenshotResult> => {
            return (await window.electron?.ipcRenderer.invokeMessage(
              'edge:view-screenshot',
              [{ tabId }],
            )) as WebViewScreenshotResult;
          },
          getWebviewElement: (): Element | null => null,
          getWebContentsId: (): number => 0,
        }),
        [tabId],
      );

      // info 重试当前 URL（错误页按钮触发）
      const handleRetry = useCallback(() => {
        setLoadError(null);
        void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
          tabId,
          'reload',
        ]);
      }, [tabId]);

      return (
        <WebViewWrapper $isActive={isActive} $rightInset={rightInset}>
          <div ref={webviewContainerRef} className="w-full h-full" />
          {loadError ? (
            <ErrorOverlay>
              <ErrorIcon>⚠️</ErrorIcon>
              <ErrorTitle>无法访问此页面</ErrorTitle>
              <ErrorDetail>
                {loadError.errorDescription}（{loadError.errorCode}）
              </ErrorDetail>
              <RetryButton onClick={handleRetry}>重新加载</RetryButton>
            </ErrorOverlay>
          ) : null}
        </WebViewWrapper>
      );
    },
  ),
);

EdgeWebView.displayName = 'EdgeWebView';
