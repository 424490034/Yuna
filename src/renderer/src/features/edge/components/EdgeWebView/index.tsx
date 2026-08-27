import React, {
  memo,
  useEffect,
  useRef,
  useCallback,
  useState,
  forwardRef,
  useImperativeHandle,
} from 'react';
import styled from 'styled-components';
import { NewTabRequestData } from '../../types';
import type { CapturedElement, CapturedPageContext } from '../AiSidebar/types';
import {
  createDisableElementSelectionScript,
  createElementSelectionScript,
  ElementSelectionMessagePrefix,
  type ElementSelectionScriptMessage,
} from '../AiSidebar/utils/elementSelectionScript';
import {
  createPageCaptureScript,
  type PageCaptureScriptResult,
} from '../AiSidebar/utils/pageCaptureScript';

/**
 * EdgeWebView 组件属性
 */
interface EdgeWebViewProps {
  /** 标签页 ID */
  tabId: string;

  /** URL 地址 */
  url: string;

  /** 是否激活 */
  isActive: boolean;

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
}

/**
 * EdgeWebView 暴露的方法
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

  /** 打开开发者工具 */
  openDevTools: () => void;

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

  /** 捕获整页内容（含截图） */
  captureFullPage: () => Promise<CapturedPageContext | null>;

  /** 当前页面是否支持整页分析 */
  isPageCaptureSupported: () => boolean;

  /**
   * 执行页面操作
   * 通过 webview.executeJavaScript() 注入操作脚本到 WebView 内部页面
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
   * 获取 WebView DOM 元素
   * @returns WebviewElement 或 null
   */
  getWebviewElement: () => Element | null;

  /** 获取 webview 的 webContentsId */
  getWebContentsId: () => number;
}

/**
 * WebView 元素类型定义
 */
interface WebviewElement extends HTMLElement {
  src: string;
  setZoomLevel: (level: number) => void;
  openDevTools: () => void;
  reload: () => void;
  stop: () => void;
  loadURL: (url: string) => void;
  goBack: () => void;
  goForward: () => void;
  getURL: () => string;
  getTitle: () => string;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  isLoading?: () => boolean;
  getFavicon?: () => string;
  executeJavaScript: (code: string) => Promise<unknown>;
  // info 整页截图（Electron webview 原生 API）
  capturePage?: () => Promise<ElectronNativeImage>;
  /** 获取 webview 的 webContentsId */
  getWebContentsId: () => number;
}

// info Electron NativeImage 类型（仅用到的字段）
interface ElectronNativeImage {
  // info 图片是否为空
  isEmpty: () => boolean;
  // info 获取图片尺寸
  getSize: () => { width: number; height: number };
  // info 缩放图片
  resize: (options: {
    width?: number;
    height?: number;
    quality?: 'good' | 'better' | 'best';
  }) => ElectronNativeImage;
  // info 转 JPEG base64
  toJPEG: (quality: number) => Buffer;
  // info 转 base64 字符串
  toDataURL: () => string;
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

/**
 * WebView 导航事件
 */
interface WebviewNavigateEvent extends Event {
  /** 导航 URL */
  url?: string;

  /** 是否主框架导航 */
  isMainFrame?: boolean;
}

/**
 * WebView 新窗口事件
 */
interface WebviewNewWindowEvent extends Event {
  /** 阻止默认行为 */
  preventDefault: () => void;

  /** 新窗口 URL */
  url?: string;

  /** 打开方式 */
  disposition?: string;
}

/**
 * WebView 标题事件
 */
interface WebviewTitleEvent extends Event {
  /** 页面标题 */
  title?: string;
}

/**
 * WebView 图标事件
 */
interface WebviewFaviconEvent extends Event {
  /** 页面图标列表 */
  favicons?: string[];
}

/**
 * WebView 控制台消息事件（用于元素选择跨进程通信）
 */
interface WebviewConsoleMessageEvent extends Event {
  /** 控制台消息内容 */
  message: string;
}

/**
 * WebView 容器
 */
const WebViewWrapper = styled.div<{ $isActive: boolean }>`
  width: 100%;
  height: 100%;
  display: ${(props) => (props.$isActive ? 'block' : 'none')};
  position: relative;
`;

/**
 * Edge WebView 组件
 * 负责渲染单个 WebView 实例
 */
export const EdgeWebView = memo(
  forwardRef<EdgeWebViewRef, EdgeWebViewProps>(
    (
      {
        tabId,
        url,
        isActive,
        onTitleChange,
        onFaviconChange,
        onLoadingChange,
        onNavigationChange,
        onUrlChange,
        onNewTabRequest,
        onRecordVisit,
        onElementSelected,
        onElementSelectionCancel,
      },
      ref,
    ) => {
      const webviewContainerRef = useRef<HTMLDivElement>(null);
      // info 容器布局监听（ResizeObserver），卸载时断开避免泄漏
      const layoutObserverRef = useRef<ResizeObserver | null>(null);
      const webviewRef = useRef<WebviewElement | null>(null);
      const onTitleChangeRef = useRef(onTitleChange);
      const onFaviconChangeRef = useRef(onFaviconChange);
      const onLoadingChangeRef = useRef(onLoadingChange);
      const onNavigationChangeRef = useRef(onNavigationChange);
      const onUrlChangeRef = useRef(onUrlChange);
      const onNewTabRequestRef = useRef(onNewTabRequest);
      const onRecordVisitRef = useRef(onRecordVisit);
      const onElementSelectedRef = useRef(onElementSelected);
      const onElementSelectionCancelRef = useRef(onElementSelectionCancel);
      const loadingFallbackTimerRef = useRef<ReturnType<
        typeof setTimeout
      > | null>(null);
      const canUseWebviewRef = useRef<
        (webview: WebviewElement | null) => boolean
      >(() => false);
      const startLoadingRef = useRef<() => void>(() => undefined);
      const loadedUrlRef = useRef('');
      // 追踪 WebView 内部导航产生的 URL（如 pushState/hashChange/navigate）
      // 用于阻止 useEffect([url]) 将同一 URL 回写为 webview.src，避免 SPA pushState 后触发全页刷新 -> 死循环
      const internalNavigatedUrlRef = useRef('');
      // DOM 就绪状态
      const isDomReadyRef = useRef(false);
      // 加载重试计数（防止 URL 反复加载同一地址）
      const retryCountRef = useRef(0);
      const lastRetryUrlRef = useRef('');
      const MAX_RETRY_COUNT = 3;

      // 注入 webview 的 preload 脚本路径（undefined = 尚未就绪，'' = 无 preload）
      const [edgePreloadPath, setEdgePreloadPath] = useState<string | undefined>(
        undefined,
      );

      // 挂载时从主进程拉取 preload 脚本路径（供检查器建立帧 token 绑定）
      useEffect(() => {
        let cancelled = false;
        const promise = window.electron?.ipcRenderer.invokeMessage(
          'edge:get-preload-path',
        ) as Promise<{ preloadPath?: string }> | undefined;
        promise
          ?.then((res) => {
            if (!cancelled) {
              setEdgePreloadPath(res?.preloadPath ?? '');
            }
          })
          .catch(() => {
            if (!cancelled) {
              setEdgePreloadPath('');
            }
          });
        return () => {
          cancelled = true;
        };
      }, []);

      // WebView ID（基于 tabId）
      const webviewId = `edge-webview-${tabId}`;

      /**
       * 清理加载兜底定时器
       */
      const clearLoadingFallbackTimer = useCallback(() => {
        if (!loadingFallbackTimerRef.current) {
          return;
        }

        clearTimeout(loadingFallbackTimerRef.current);
        loadingFallbackTimerRef.current = null;
      }, []);

      /**
       * 结束加载状态
       */
      const finishLoading = useCallback(() => {
        clearLoadingFallbackTimer();
        onLoadingChangeRef.current?.(false);
      }, [clearLoadingFallbackTimer]);

      /**
       * 开始加载状态
       */
      const startLoading = useCallback(() => {
        clearLoadingFallbackTimer();
        onLoadingChangeRef.current?.(true);
        loadingFallbackTimerRef.current = setTimeout(() => {
          finishLoading();
        }, 15000);
      }, [clearLoadingFallbackTimer, finishLoading]);

      onTitleChangeRef.current = onTitleChange;
      onFaviconChangeRef.current = onFaviconChange;
      onLoadingChangeRef.current = onLoadingChange;
      onNavigationChangeRef.current = onNavigationChange;
      onUrlChangeRef.current = onUrlChange;
      onNewTabRequestRef.current = onNewTabRequest;
      onRecordVisitRef.current = onRecordVisit;
      onElementSelectedRef.current = onElementSelected;
      onElementSelectionCancelRef.current = onElementSelectionCancel;

      /**
       * 判断 WebView 是否已挂载
       */
      const isWebviewMounted = useCallback((webview: WebviewElement | null) => {
        return Boolean(webview && document.body.contains(webview));
      }, []);

      /**
       * 判断 WebView 是否可调用方法
       */
      const canUseWebview = useCallback(
        (webview: WebviewElement | null) => {
          return Boolean(isWebviewMounted(webview) && isDomReadyRef.current);
        },
        [isWebviewMounted],
      );

      canUseWebviewRef.current = canUseWebview;
      startLoadingRef.current = startLoading;

      /**
       * 安全加载 URL
       */
      const loadUrlWhenReady = useCallback(
        (webview: WebviewElement | null, nextUrl: string) => {
          if (!webview || !nextUrl) {
            return;
          }

          const currentUrl = canUseWebview(webview)
            ? webview.getURL() || webview.src
            : webview.src || loadedUrlRef.current;

          if (currentUrl === nextUrl || loadedUrlRef.current === nextUrl) {
            return;
          }

          loadedUrlRef.current = nextUrl;

          if (!canUseWebview(webview)) {
            startLoading();
            webview.src = nextUrl;
            return;
          }

          startLoading();
          webview.src = nextUrl;
        },
        [canUseWebview, startLoading],
      );

      /**
       * 创建 WebView
       */
      useEffect(() => {
        const container = webviewContainerRef.current;

        if (!container) {
          return;
        }

        // 如果已存在，不重复创建
        if (webviewRef.current) {
          return;
        }

        // 等待 preload 路径就绪后再创建（避免 webview 加载时错过 preload 注入）
        if (edgePreloadPath === undefined) {
          return;
        }

        // 创建 WebView 元素
        const webview = document.createElement('webview') as WebviewElement;
        webview.id = webviewId;
        webview.setAttribute('webpreferences', '');
        webview.setAttribute('title', '网页');
        webview.setAttribute('allowpopups', '');
        // info 注入主进程生成的 preload 脚本（帧 token 供检查器绑定元素上下文）
        // info file:// URL 需编码：Windows userData 可能含中文/空格（如 C:/Users/徐立/...）
        if (edgePreloadPath) {
          webview.setAttribute(
            'preload',
            `file://${encodeURI(edgePreloadPath.replace(/\\/g, '/'))}`,
          );
        }

        // 设置 Edge 专用的 UserAgent
        const userAgent =
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 YunaPlatform/Edge';
        webview.setAttribute('useragent', userAgent);

        webview.style.width = '100%';
        webview.style.height = '100%';
        webview.style.border = 'none';

        container.appendChild(webview);
        webviewRef.current = webview;

        /**
         * 判断当前 WebView 是否已挂载
         */
        const isCurrentWebviewMounted = () => {
          return document.body.contains(webview);
        };

        /**
         * 判断当前 WebView 是否可调用方法
         */
        const canUseCurrentWebview = () => {
          return isCurrentWebviewMounted() && isDomReadyRef.current;
        };

        /**
         * 结束当前 WebView 加载状态
         */
        const finishCurrentLoading = () => {
          if (loadingFallbackTimerRef.current) {
            clearTimeout(loadingFallbackTimerRef.current);
            loadingFallbackTimerRef.current = null;
          }

          onLoadingChangeRef.current?.(false);
        };

        /**
         * 开始当前 WebView 加载状态
         */
        const startCurrentLoading = () => {
          if (loadingFallbackTimerRef.current) {
            clearTimeout(loadingFallbackTimerRef.current);
          }

          onLoadingChangeRef.current?.(true);
          loadingFallbackTimerRef.current = setTimeout(() => {
            finishCurrentLoading();
          }, 15000);
        };

        /**
         * 同步 WebView 加载状态
         */
        const syncLoadingState = () => {
          if (!canUseCurrentWebview()) {
            finishCurrentLoading();
            return;
          }

          const currentLoading = webview.isLoading?.() || false;
          onLoadingChangeRef.current?.(currentLoading);
        };

        /**
         * 判断是否主框架导航事件
         */
        const isMainFrameNavigation = (event: Event) => {
          const navigateEvent = event as WebviewNavigateEvent;

          return navigateEvent.isMainFrame !== false;
        };

        /**
         * 处理主框架开始加载
         */
        const handleMainFrameStartLoading = (event: Event) => {
          if (!isMainFrameNavigation(event)) {
            return;
          }

          startCurrentLoading();
        };

        /**
         * 同步当前 URL
         */
        const syncCurrentUrl = (eventUrl?: string) => {
          if (!eventUrl && !canUseCurrentWebview()) {
            return;
          }

          const currentUrl = eventUrl || webview.src || loadedUrlRef.current;

          if (currentUrl) {
            onUrlChangeRef.current?.(currentUrl);
          }
        };

        /**
         * 同步页面元信息
         */
        const syncPageMeta = () => {
          if (!isCurrentWebviewMounted()) {
            return null;
          }

          const currentUrl = canUseCurrentWebview()
            ? webview.getURL() || webview.src
            : webview.src || loadedUrlRef.current;
          const currentTitle = canUseCurrentWebview()
            ? webview.getTitle() || '新标签页'
            : '新标签页';
          const favicon = canUseCurrentWebview()
            ? webview.getFavicon?.()
            : undefined;

          onTitleChangeRef.current?.(currentTitle);
          if (favicon) {
            onFaviconChangeRef.current?.(favicon);
          }
          if (canUseCurrentWebview()) {
            onNavigationChangeRef.current?.(
              webview.canGoBack(),
              webview.canGoForward(),
            );
          }
          syncCurrentUrl(currentUrl);

          return {
            url: currentUrl,
            title: currentTitle,
            favicon,
          };
        };

        /**
         * 停止加载事件
         */
        const handleDidStopLoading = () => {
          syncPageMeta();
          finishCurrentLoading();
        };

        /**
         * 完成加载事件
         */
        const handleDidFinishLoad = () => {
          const pageMeta = syncPageMeta();
          finishCurrentLoading();

          if (pageMeta) {
            onRecordVisitRef.current?.(pageMeta);
          }
        };

        /**
         * 主框架完成加载事件
         */
        const handleMainFrameFinishLoad = (event: Event) => {
          if (!isMainFrameNavigation(event)) {
            return;
          }

          handleDidStopLoading();
        };

        /**
         * 加载失败事件
         * ERR_ABORTED(-3) 是正常导航中止（如重定向取消前一个请求），不需要同步 URL
         * 其他错误（如 ERR_FAILED -2）表示导航失败，禁止同步 URL/元信息
         * 否则会将失败 URL 传回父组件触发重渲染，导致死循环加载
         * webview did-fail-load 回调签名: (event, errorCode, errorDescription, validatedURL)
         */
        const handleDidFailLoad = () => {
          // 所有加载失败均不同步 URL：导航未成功，URL/标题/图标不应变化
          // 同步失败 URL 会触发父组件 updateTab → 重渲染 → 重新设置 webview.src → 死循环
          finishCurrentLoading();
        };

        /**
         * 布局上报：读取 webview 容器尺寸与缩放，驱动主进程设备仿真重放
         * scale 取 devicePixelRatio（宿主 HiDPI 缩放），作为仿真缩放系数的一部分
         */
        const reportLayout = (webContentsId: number) => {
          const container = webviewContainerRef.current;
          if (!container) {
            return;
          }
          const rect = container.getBoundingClientRect();
          const hostZoom = window.devicePixelRatio || 1;
          window.electron?.ipcRenderer.sendMessage('edge:apply-screen-emulation', [
            {
              webContentsId,
              containerWidth: Math.round(rect.width),
              containerHeight: Math.round(rect.height),
              // info 布局无额外 zoom 时取 1（设备画像负责 emulation 视口缩放）
              scale: 1,
              hostZoom,
            },
          ]);
        };

        /**
         * 监听容器尺寸变化并持续上报布局（容器 resize/缩放下驱动仿真重放）
         */
        const observeContainerLayout = (webContentsId: number) => {
          const container = webviewContainerRef.current;
          if (!container || typeof ResizeObserver === 'undefined') {
            return;
          }
          const observer = new ResizeObserver(() => reportLayout(webContentsId));
          observer.observe(container);
          layoutObserverRef.current = observer;
        };

        /**
         * DOM 就绪事件
         * 安装 addEventListener 代理追踪交互事件（方案一）：捕获页面初始化后
         * 动态创建的交互元素的 addEventListener 调用，配合 FlatDomTree 的
         * __hasClickHandler 检测 + parent 链冒泡推断识别交互元素
         */
        const handleDomReady = () => {
          isDomReadyRef.current = true;
          // info F41 修复：webview dom-ready 后立即上报 webContentsId
          // info 确保主进程 getTabWebContents 能获取到真实的 webview WebContents
          // info 注：getWebContentsId() 在 dom-ready 之后才可安全调用
          try {
            const wv = webview as unknown as {
              getWebContentsId?: () => number;
            };
            const wcId = wv.getWebContentsId?.();
            if (wcId) {
              window.electron?.ipcRenderer.sendMessage(
                'edge:update-webview-contents',
                [{ conversationId: tabId, webContentsId: wcId }],
              );
              // info 布局上报：立即上报一次并注册容器尺寸监听（驱动设备仿真重放）
              reportLayout(wcId);
              observeContainerLayout(wcId);
            }
          } catch {
            // info 上报失败不影响主流程
          }
          // info 安装 addEventListener 代理（仅首次 dom-ready 执行）
          webview
            .executeJavaScript(
              `(function(){if(window.__pcET)return;window.__pcET=true;var _orig=EventTarget.prototype.addEventListener;EventTarget.prototype.addEventListener=function(t,h,o){if(t==='click'||t==='mousedown'||t==='mouseup'||t==='dblclick'){this.__hasClickHandler=true}return _orig.call(this,t,h,o)}})()`,
            )
            .catch(() => {
              // info 代理安装失败不阻塞（降级运行）
            });
          syncPageMeta();
          syncLoadingState();
        };

        /**
         * 渲染进程异常事件
         */
        const handleRenderProcessGone = () => {
          finishCurrentLoading();
        };

        /**
         * 导航事件
         * 记录内部导航 URL，用于阻止 useEffect([url]) 将 WebView 自身导航产生的 URL 回写为 webview.src
         */
        const handleDidNavigate = (event: WebviewNavigateEvent) => {
          internalNavigatedUrlRef.current = event.url || '';

          if (canUseCurrentWebview()) {
            onNavigationChangeRef.current?.(
              webview.canGoBack(),
              webview.canGoForward(),
            );
          }

          syncCurrentUrl(event.url);
        };

        /**
         * 新窗口事件
         */
        const handleNewWindow = (event: WebviewNewWindowEvent) => {
          event.preventDefault();

          if (!event.url) {
            return;
          }

          onNewTabRequestRef.current?.({
            url: event.url,
            disposition: event.disposition || 'new-window',
            timestamp: Date.now(),
          });
        };

        /**
         * 页面标题更新事件
         */
        const handlePageTitleUpdated = (event: WebviewTitleEvent) => {
          if (event.title) {
            onTitleChangeRef.current?.(event.title);
          }
        };

        /**
         * 页面图标更新事件
         */
        const handlePageFaviconUpdated = (event: WebviewFaviconEvent) => {
          if (event.favicons && event.favicons.length > 0) {
            onFaviconChangeRef.current?.(event.favicons[0]);
          }
        };

        /**
         * 元素选择消息事件（通过 webview console-message 事件跨进程通信）
         */
        const handleConsoleMessage = (event: WebviewConsoleMessageEvent) => {
          const msg = event.message;

          // info F37 调试探针：转发注入脚本的 [F37-INJECT] 日志到主进程，便于在主日志流排查
          if (msg && msg.indexOf('[F37-INJECT]') === 0) {
            try {
              window.electron?.ipcRenderer.sendMessage('edge:debug-log', [msg]);
            } catch {
              // info 转发失败忽略，不影响主流程
            }
          }

          // info 仅处理带前缀的元素选择消息
          if (!msg || !msg.startsWith(ElementSelectionMessagePrefix)) {
            return;
          }

          try {
            const jsonStr = msg.slice(ElementSelectionMessagePrefix.length);
            const payload = JSON.parse(
              jsonStr,
            ) as ElementSelectionScriptMessage;

            if (payload.type === 'add' && payload.element) {
              onElementSelectedRef.current?.(payload.element);
              return;
            }

            onElementSelectionCancelRef.current?.();
          } catch {
            onElementSelectionCancelRef.current?.();
          }
        };

        // 添加事件监听
        webview.addEventListener('did-start-loading', startCurrentLoading);
        webview.addEventListener(
          'did-start-navigation',
          handleMainFrameStartLoading,
        );
        webview.addEventListener('will-navigate', handleMainFrameStartLoading);
        webview.addEventListener('did-stop-loading', handleDidStopLoading);
        webview.addEventListener('did-finish-load', handleDidFinishLoad);
        webview.addEventListener('did-fail-load', handleDidFailLoad);
        webview.addEventListener(
          'did-frame-finish-load',
          handleMainFrameFinishLoad,
        );
        webview.addEventListener('dom-ready', handleDomReady);
        webview.addEventListener(
          'render-process-gone',
          handleRenderProcessGone,
        );
        webview.addEventListener('crashed', handleRenderProcessGone);
        webview.addEventListener(
          'did-navigate',
          handleDidNavigate as EventListener,
        );
        webview.addEventListener(
          'did-navigate-in-page',
          handleDidNavigate as EventListener,
        );
        webview.addEventListener(
          'new-window',
          handleNewWindow as EventListener,
        );
        webview.addEventListener(
          'page-title-updated',
          handlePageTitleUpdated as EventListener,
        );
        webview.addEventListener(
          'page-favicon-updated',
          handlePageFaviconUpdated as EventListener,
        );
        // info 元素选择消息通过 webview console-message 事件跨进程通信
        webview.addEventListener(
          'console-message',
          handleConsoleMessage as EventListener,
        );

        // 清理事件监听
        return () => {
          isDomReadyRef.current = false;
          // info 断开容器布局监听（卸载时释放 ResizeObserver）
          layoutObserverRef.current?.disconnect();
          layoutObserverRef.current = null;
          if (loadingFallbackTimerRef.current) {
            clearTimeout(loadingFallbackTimerRef.current);
            loadingFallbackTimerRef.current = null;
          }
          webview.removeEventListener('did-start-loading', startCurrentLoading);
          webview.removeEventListener(
            'did-start-navigation',
            handleMainFrameStartLoading,
          );
          webview.removeEventListener(
            'will-navigate',
            handleMainFrameStartLoading,
          );
          webview.removeEventListener('did-stop-loading', handleDidStopLoading);
          webview.removeEventListener('did-finish-load', handleDidFinishLoad);
          webview.removeEventListener('did-fail-load', handleDidFailLoad);
          webview.removeEventListener(
            'did-frame-finish-load',
            handleMainFrameFinishLoad,
          );
          webview.removeEventListener('dom-ready', handleDomReady);
          webview.removeEventListener(
            'render-process-gone',
            handleRenderProcessGone,
          );
          webview.removeEventListener('crashed', handleRenderProcessGone);
          webview.removeEventListener(
            'did-navigate',
            handleDidNavigate as EventListener,
          );
          webview.removeEventListener(
            'did-navigate-in-page',
            handleDidNavigate as EventListener,
          );
          webview.removeEventListener(
            'new-window',
            handleNewWindow as EventListener,
          );
          webview.removeEventListener(
            'page-title-updated',
            handlePageTitleUpdated as EventListener,
          );
          webview.removeEventListener(
            'page-favicon-updated',
            handlePageFaviconUpdated as EventListener,
          );
          // info 清理 console-message 事件监听
          webview.removeEventListener(
            'console-message',
            handleConsoleMessage as EventListener,
          );
          webview.remove();
          webviewRef.current = null;
          loadedUrlRef.current = '';
        };
      }, [webviewId, tabId, edgePreloadPath]);

      /**
       * 更新 URL
       * 内置重试计数限制：同一 URL 短时间内最多重试 MAX_RETRY_COUNT 次
       */
      useEffect(() => {
        const webview = webviewRef.current;

        if (!webview || !url) {
          return;
        }

        const currentUrl = canUseWebviewRef.current(webview)
          ? webview.getURL() || webview.src
          : webview.src || loadedUrlRef.current;

        if (currentUrl === url || loadedUrlRef.current === url) {
          return;
        }

        // 如果 URL 来自 WebView 内部导航（pushState/navigate），跳过回写 webview.src
        // 防止 SPA pushState 后因 getURL() 返回空字符串导致退化为 webview.src（旧值），
        // 比较失败后设置 webview.src 触发全页刷新，造成无限刷新死循环
        if (internalNavigatedUrlRef.current === url) {
          internalNavigatedUrlRef.current = '';
          return;
        }

        // 重试计数：同一 URL 超过最大重试次数则跳过
        if (lastRetryUrlRef.current === url) {
          retryCountRef.current += 1;
          if (retryCountRef.current > MAX_RETRY_COUNT) {
            return;
          }
        } else {
          lastRetryUrlRef.current = url;
          retryCountRef.current = 1;
        }

        loadedUrlRef.current = url;

        if (!canUseWebviewRef.current(webview)) {
          startLoadingRef.current();
          webview.src = url;
          return;
        }

        startLoadingRef.current();
        webview.src = url;
      }, [url]);

      /**
       * 刷新页面
       */
      const reload = useCallback(() => {
        const webview = webviewRef.current;

        if (!canUseWebview(webview)) {
          return;
        }

        startLoading();
        webview?.reload();
      }, [canUseWebview, startLoading]);

      /**
       * 停止加载
       */
      const stop = useCallback(() => {
        const webview = webviewRef.current;

        if (!canUseWebview(webview)) {
          return;
        }

        webview?.stop();
        finishLoading();
      }, [canUseWebview, finishLoading]);

      /**
       * 后退
       */
      const goBack = useCallback(() => {
        const webview = webviewRef.current;

        if (!canUseWebview(webview)) {
          return;
        }

        webview?.goBack();
      }, [canUseWebview]);

      /**
       * 前进
       */
      const goForward = useCallback(() => {
        const webview = webviewRef.current;

        if (!canUseWebview(webview)) {
          return;
        }

        webview?.goForward();
      }, [canUseWebview]);

      /**
       * 加载 URL（用户主动导航时重置重试计数）
       */
      const loadURL = useCallback(
        (newUrl: string) => {
          retryCountRef.current = 0;
          lastRetryUrlRef.current = '';
          loadUrlWhenReady(webviewRef.current, newUrl);
        },
        [loadUrlWhenReady],
      );

      /**
       * 打开开发者工具
       */
      const openDevTools = useCallback(() => {
        const webview = webviewRef.current;

        if (!canUseWebview(webview)) {
          return;
        }

        webview?.openDevTools();
      }, [canUseWebview]);

      /**
       * 获取当前 URL
       */
      const getURL = useCallback(() => {
        const webview = webviewRef.current;

        if (!canUseWebview(webview)) {
          return '';
        }

        return webview?.getURL() || '';
      }, [canUseWebview]);

      /**
       * 当前页面是否支持元素选择
       */
      const isElementSelectionSupported = useCallback(() => {
        const currentUrl =
          webviewRef.current?.getURL?.() ||
          webviewRef.current?.src ||
          loadedUrlRef.current;

        if (!currentUrl) {
          return false;
        }

        return !/^(chrome|edge|file|about):/i.test(currentUrl);
      }, []);

      /**
       * 获取页面标题
       */
      const getTitle = useCallback(() => {
        const webview = webviewRef.current;

        if (!canUseWebview(webview)) {
          return '';
        }

        return webview?.getTitle() || '';
      }, [canUseWebview]);

      /**
       * 启用元素选择模式
       */
      const enableElementSelection = useCallback(() => {
        const webview = webviewRef.current;

        if (
          !webview ||
          !canUseWebview(webview) ||
          !isElementSelectionSupported()
        ) {
          return;
        }

        void webview.executeJavaScript(createElementSelectionScript());
      }, [canUseWebview, isElementSelectionSupported]);

      /**
       * 禁用元素选择模式
       */
      const disableElementSelection = useCallback(() => {
        const webview = webviewRef.current;

        if (!webview || !canUseWebview(webview)) {
          return;
        }

        void webview.executeJavaScript(createDisableElementSelectionScript());
      }, [canUseWebview]);

      /**
       * 当前页面是否支持整页分析
       */
      const isPageCaptureSupported = useCallback(() => {
        const webview = webviewRef.current;

        // info webview 未挂载或未 dom-ready 时直接返回 false
        if (!webview || !canUseWebview(webview)) {
          return false;
        }

        // info getURL 在 dom-ready 前调用会抛错，使用 try-catch 防御
        let currentUrl = '';
        try {
          currentUrl =
            webview.getURL?.() || webview.src || loadedUrlRef.current;
        } catch {
          // info dom-ready 前调用 getURL 会抛错，降级使用 src 或已加载 URL
          currentUrl = webview.src || loadedUrlRef.current;
        }

        if (!currentUrl) {
          return false;
        }

        // info 仅支持 http/https 协议
        return /^https?:/i.test(currentUrl);
      }, [canUseWebview]);

      /**
       * 捕获整页内容（DOM 提取 + 截图）
       * 返回 null 表示页面不支持，抛出 Error 表示提取失败
       */
      const captureFullPage =
        useCallback(async (): Promise<CapturedPageContext | null> => {
          const webview = webviewRef.current;

          if (
            !webview ||
            !canUseWebview(webview) ||
            !isPageCaptureSupported()
          ) {
            return null;
          }

          // info 超时包装：防止脚本注入或截图永久挂起
          function withTimeout<T>(
            promise: Promise<T>,
            ms: number,
            errorCode: string,
          ): Promise<T> {
            let timer: ReturnType<typeof setTimeout> | undefined;
            return Promise.race([
              promise,
              new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error(errorCode)), ms);
              }),
            ]).finally(() => {
              if (timer) clearTimeout(timer);
            });
          }

          // info 1. 执行 DOM 提取脚本（10 秒超时）
          const scriptResultRaw = await withTimeout(
            webview.executeJavaScript(createPageCaptureScript()),
            10000,
            'CAPTURE_TIMEOUT',
          );

          // info 类型守卫：判断脚本返回值是否包含错误标记
          const hasCaptureError = (
            value: unknown,
          ): value is { __error: string } => {
            return Boolean(
              value && typeof value === 'object' && '__error' in value,
            );
          };

          // info 类型守卫：判断脚本返回值是否为有效的提取结果
          const isValidPageCaptureData = (
            value: unknown,
          ): value is PageCaptureScriptResult => {
            if (!value || typeof value !== 'object') return false;
            const obj = value as Record<string, unknown>;
            return (
              typeof obj.meta === 'object' &&
              obj.meta !== null &&
              typeof obj.mainText === 'string' &&
              typeof obj.fullHtml === 'string'
            );
          };

          if (hasCaptureError(scriptResultRaw)) {
            throw new Error(
              `CAPTURE_DOM_EXTRACTION_FAILED: ${scriptResultRaw.__error}`,
            );
          }

          if (!isValidPageCaptureData(scriptResultRaw)) {
            throw new Error('CAPTURE_DOM_EXTRACTION_FAILED: invalid_result');
          }

          // info 解构剔除可能的 __error 字段（避免修改外部对象）
          const { __error: _ignored, ...pageData } = scriptResultRaw;

          // info 2. 尝试截图（15 秒超时，失败时降级为 undefined）
          let screenshot: string | undefined;
          try {
            if (typeof webview.capturePage === 'function') {
              const image = await withTimeout(
                webview.capturePage(),
                15000,
                'CAPTURE_SCREENSHOT_TIMEOUT',
              );
              if (image && !image.isEmpty()) {
                const size = image.getSize();
                let target = image;
                // info 宽度超过 1920 时按比例缩放
                if (size.width > 1920) {
                  target = image.resize({ width: 1920 });
                }
                // info 使用 JPEG 0.7 质量压缩（与设计文档对齐，约 200-500KB）
                const jpegBuffer = target.toJPEG(70);
                screenshot = jpegBuffer.toString('base64');
              }
            }
          } catch {
            // info 截图失败不阻塞主流程
          }

          // info 3. 组装完整上下文
          const context: CapturedPageContext = {
            meta: pageData.meta,
            mainText: pageData.mainText,
            outline: pageData.outline,
            resources: pageData.resources,
            fullHtml: pageData.fullHtml,
            screenshot,
          };

          return context;
        }, [canUseWebview, isPageCaptureSupported]);

      /**
       * 等待 WebView 加载完成（isLoading=false）
       * 覆盖"页面导航中调用 executeJavaScript"竞态：导航期间 guest 可能无法执行脚本
       * @param webview WebView 元素
       * @param timeoutMs 最大等待时间（默认 2000ms），超时不阻断
       * @returns 是否已空闲（false 表示仍在加载）
       */
      const waitForWebviewIdle = useCallback(
        async (webview: WebviewElement, timeoutMs = 2000): Promise<boolean> => {
          // info WebView 不支持 isLoading 查询时直接放行
          if (typeof webview.isLoading !== 'function') {
            return true;
          }
          const start = Date.now();
          // info 轮询等待页面加载完成，最多等待 timeoutMs
          while (webview.isLoading() && Date.now() - start < timeoutMs) {
            await new Promise<void>((resolve) => setTimeout(resolve, 100));
          }
          // info 返回是否已空闲
          return !webview.isLoading();
        },
        [],
      );

      /**
       * 捕获 WebView 整页截图（滚动分段 + Canvas 拼接）
       * 先滚动到底部触发懒加载 → 获取页面实际高度（上限 15000px）→
       * 如果页面较短（≤ 1.5 个视口）则单次截图；
       * 否则按视口高度分段滚动 capturePage，最后用 Canvas drawImage 裁剪拼接，
       * 返回 dataUrl + rawBuffer 兼容手动按钮和模型调用两套消费链路。
       */
      const captureScreenshot =
        useCallback(async (): Promise<WebViewScreenshotResult> => {
          const webview = webviewRef.current;

          // ── 防护检查 ────────────────────────────────────────────────
          if (!webview || !canUseWebview(webview)) {
            return {
              success: false,
              error: 'WebView 未就绪',
              errorCode: 'WEBVIEW_NOT_READY',
            };
          }

          let currentUrl = '';
          try {
            currentUrl =
              webview.getURL?.() || webview.src || loadedUrlRef.current;
          } catch {
            currentUrl = webview.src || loadedUrlRef.current;
          }
          if (
            currentUrl &&
            !currentUrl.startsWith('http://') &&
            !currentUrl.startsWith('https://')
          ) {
            return {
              success: false,
              error: '当前页面协议不支持截图',
              errorCode: 'CSP_BLOCKED',
            };
          }

          if (typeof webview.capturePage !== 'function') {
            return {
              success: false,
              error: '当前 WebView 不支持截图',
              errorCode: 'WEBVIEW_NOT_READY',
            };
          }

          await waitForWebviewIdle(webview);

          // ── 工具函数 ────────────────────────────────────────────────
          function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
            let timer: ReturnType<typeof setTimeout> | undefined;
            return Promise.race([
              promise,
              new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error('截图超时')), ms);
              }),
            ]).finally(() => {
              if (timer) clearTimeout(timer);
            });
          }

          function delay(ms: number): Promise<void> {
            return new Promise((resolve) => setTimeout(resolve, ms));
          }

          const MAX_SCROLL = 15000;
          const CAPTURE_TIMEOUT = 15000;

          try {
            // ── Phase 1: 获取页面尺寸（自动发现滚动容器） ──────────
            // 先滚动到底部触发懒加载，获取 scrollHeight / innerHeight
            // 对于 SPA，滚动容器可能是 div 而非 document，需要自动探测
            const pageInfo: unknown = await withTimeout(
              webview.executeJavaScript(`
                (function(){
                  var docEl = document.documentElement;
                  var body = document.body;
                  var ih = window.innerHeight || 0;

                  // 从指定元素获取尺寸
                  function meas(el) {
                    if (!el) return null;
                    try {
                      var sh = Math.max(el.scrollHeight || 0, el.offsetHeight || 0);
                      var pw = Math.max(el.clientWidth || 0, el.scrollWidth || 0);
                      var cih = (el === docEl || el === body) ? ih : (el.clientHeight || ih);
                      return { scrollHeight: sh, innerHeight: cih, pageWidth: pw };
                    } catch(e) { return null; }
                  }

                  // 生成唯一 CSS 选择器
                  function sel(el) {
                    if (!el || el === docEl || el === body) return '';
                    if (el.id) return '#' + CSS.escape(el.id);
                    // 用 tag + class 构建（最多 2 个 class）
                    var tag = el.tagName.toLowerCase();
                    var cls = '';
                    if (el.className && typeof el.className === 'string') {
                      cls = el.className.trim().split(/\\s+/).filter(function(c){ return c.length > 0; }).slice(0,2).map(function(c){ return '.' + CSS.escape(c); }).join('');
                    }
                    return tag + cls;
                  }

                  // 查找实际滚动容器
                  function findContainer() {
                    var m;

                    // 1. documentElement 本身就是可滚动的
                    m = meas(docEl);
                    if (m && m.scrollHeight > m.innerHeight + 2) {
                      return { scrollSelector: '', scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
                    }

                    // 2. body 可滚动
                    m = meas(body);
                    if (m && m.scrollHeight > m.innerHeight + 2) {
                      return { scrollSelector: '', scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
                    }

                    // 3. 常见 SPA 容器
                    var common = document.querySelectorAll('#__next, #root, #app, #main, main, .main, [role="main"], #content, .content, #page-content, .page-content, #layout, .layout');
                    for (var i = 0; i < common.length; i++) {
                      m = meas(common[i]);
                      if (m && m.scrollHeight > m.innerHeight + 2) {
                        return { scrollSelector: sel(common[i]), scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
                      }
                    }

                    // 4. 全局扫描 overflow:auto/scroll 元素（限制 500 个避免卡死）
                    var all = docEl ? docEl.querySelectorAll('*') : [];
                    var limit = Math.min(all.length, 500);
                    var best = null, bestSh = 0, bestSel = '';
                    for (var i = 0; i < limit; i++) {
                      var el = all[i];
                      if (el === body || !el) continue;
                      try {
                        var cs = window.getComputedStyle(el);
                        var oy = cs.overflowY || '';
                        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
                          if (el.scrollHeight > bestSh) { bestSh = el.scrollHeight; best = el; bestSel = sel(el); }
                        }
                      } catch(e) {}
                    }
                    if (best) {
                      m = meas(best);
                      return { scrollSelector: bestSel, scrollHeight: bestSh, innerHeight: m ? m.innerHeight : ih, pageWidth: m ? m.pageWidth : 0 };
                    }

                    // 5. 兜底：用 documentElement 的尺寸
                    m = meas(docEl);
                    return { scrollSelector: '', scrollHeight: Math.max(m ? m.scrollHeight : ih, ih), innerHeight: m ? m.innerHeight : ih, pageWidth: m ? m.pageWidth : 0 };
                  }

                  var info = findContainer();

                  // 滚动到底部触发懒加载
                  try {
                    var scrollScript = info.scrollSelector
                      ? '(function(){ var el = document.querySelector("' + info.scrollSelector + '"); if(el) el.scrollTop = el.scrollHeight; })()'
                      : 'window.scrollTo(0, document.documentElement.scrollHeight || document.body.scrollHeight || 0)';
                    eval(scrollScript);
                  } catch(e) {}

                  return new Promise(function(r){
                    setTimeout(function(){
                      // 懒加载后重新读取尺寸
                      if (info.scrollSelector) {
                        try {
                          var el = document.querySelector(info.scrollSelector);
                          if (el) { info.scrollHeight = Math.max(el.scrollHeight || 0, info.scrollHeight); }
                        } catch(e) {}
                      } else {
                        info.scrollHeight = Math.max(document.documentElement.scrollHeight || 0, info.scrollHeight);
                      }
                      r(info);
                    }, 500);
                  });
                })()
              `),
              20000,
            );

            // 立刻回到顶部
            if (pageInfo && typeof pageInfo === 'object') {
              const scrollSelector = (pageInfo as Record<string, unknown>)
                .scrollSelector;
              if (
                scrollSelector &&
                typeof scrollSelector === 'string' &&
                scrollSelector.length > 0
              ) {
                webview
                  .executeJavaScript(
                    '(function(){ var el = document.querySelector("' +
                      scrollSelector +
                      '"); if(el) el.scrollTop = 0; })()',
                  )
                  .catch(function () {});
              } else {
                webview
                  .executeJavaScript('window.scrollTo(0, 0)')
                  .catch(function () {});
              }
            }

            if (!pageInfo || typeof pageInfo !== 'object') {
              return {
                success: false,
                error: '获取页面尺寸失败',
                errorCode: 'DIMENSION_ERROR',
              };
            }

            const info = pageInfo as {
              scrollHeight: number;
              innerHeight: number;
              pageWidth: number;
              scrollSelector: string;
            };
            // eslint-disable-next-line prefer-const
            let pageHeight = info.scrollHeight;
            const viewportHeight = info.innerHeight;
            const scrollSelector = info.scrollSelector || '';

            // 校验：尺寸无效时降级为单次可视区域截图
            // 注意：`undefined < 1` 为 false，不能仅靠 < 1 判断
            if (
              typeof pageHeight !== 'number' ||
              typeof viewportHeight !== 'number' ||
              !isFinite(pageHeight) ||
              !isFinite(viewportHeight) ||
              pageHeight < 1 ||
              viewportHeight < 1
            ) {
              // 直接走下方 Phase 2 单次截图路径
              pageHeight = 0;
            }

            // 上限裁剪
            if (pageHeight > MAX_SCROLL) {
              pageHeight = MAX_SCROLL;
            }

            // ── Phase 2: 短页面（≤ 1.5 视口或尺寸无效）→ 单次截图 ──
            if (pageHeight <= viewportHeight * 1.5 || pageHeight < 1) {
              const image = await withTimeout(
                webview.capturePage(),
                CAPTURE_TIMEOUT,
              );
              if (!image || image.isEmpty()) {
                return {
                  success: false,
                  error: '截图内容为空',
                  errorCode: 'WEBVIEW_NOT_READY',
                };
              }
              const size = image.getSize();
              let target = image;
              if (size.width > 1920) {
                target = image.resize({ width: 1920 });
              }
              const pngBuffer = (
                target as unknown as { toPNG: () => Buffer }
              ).toPNG();
              const dataUrl = `data:image/png;base64,${pngBuffer.toString('base64')}`;
              const finalSize = target.getSize();
              return {
                success: true,
                dataUrl,
                rawBuffer: new Uint8Array(
                  pngBuffer.buffer,
                  pngBuffer.byteOffset,
                  pngBuffer.byteLength,
                ),
                width: finalSize.width,
                height: finalSize.height,
              };
            }

            // ── Phase 3: 滚动分段截图 ─────────────────────────────────
            const numSegments = Math.ceil(pageHeight / viewportHeight);
            const lastSegRemaining =
              pageHeight - (numSegments - 1) * viewportHeight;
            const segments: {
              buffer: Uint8Array;
              srcWidth: number;
              srcHeight: number;
              cropHeight: number;
            }[] = [];

            for (let i = 0; i < numSegments; i++) {
              // 非最后一段：滚到 i*viewportHeight，但不越过 pageHeight-viewportHeight
              // 最后一段：滚到 (numSegments-1)*viewportHeight，让底部留空以便裁剪
              let scrollY: number;
              if (i < numSegments - 1) {
                scrollY = Math.min(
                  i * viewportHeight,
                  pageHeight - viewportHeight,
                );
              } else {
                scrollY = (numSegments - 1) * viewportHeight;
              }
              scrollY = Math.max(0, Math.floor(scrollY));

              // 根据滚动容器类型选择 scroll 方法
              if (scrollSelector) {
                // eslint-disable-next-line no-await-in-loop
                await webview.executeJavaScript(
                  `(function(){ var el = document.querySelector('${scrollSelector}'); if(el) el.scrollTop = ${scrollY}; })()`,
                );
              } else {
                // eslint-disable-next-line no-await-in-loop
                await webview.executeJavaScript(
                  `window.scrollTo(0, ${scrollY})`,
                );
              }
              // eslint-disable-next-line no-await-in-loop
              await delay(200);

              // eslint-disable-next-line no-await-in-loop
              const image = await withTimeout(
                webview.capturePage(),
                CAPTURE_TIMEOUT,
              );
              if (!image || image.isEmpty()) {
                throw new Error(`第 ${i + 1}/${numSegments} 段截图内容为空`);
              }

              let target = image;
              const size = image.getSize();
              if (size.width > 1920) {
                target = image.resize({ width: 1920 });
              }

              const pngBuffer = (
                target as unknown as { toPNG: () => Buffer }
              ).toPNG();
              const finalSize = target.getSize();

              // 计算本段有效内容高度（最后一段仅取剩余内容部分）
              let cropHeight = finalSize.height;
              if (i === numSegments - 1) {
                const proportion = lastSegRemaining / viewportHeight;
                cropHeight = Math.round(finalSize.height * proportion);
                cropHeight = Math.max(
                  1,
                  Math.min(cropHeight, finalSize.height),
                );
              }

              segments.push({
                buffer: new Uint8Array(
                  pngBuffer.buffer,
                  pngBuffer.byteOffset,
                  pngBuffer.byteLength,
                ),
                srcWidth: finalSize.width,
                srcHeight: finalSize.height,
                cropHeight,
              });
            }

            // 回到顶部
            if (scrollSelector) {
              webview
                .executeJavaScript(
                  `(function(){ var el = document.querySelector('${scrollSelector}'); if(el) el.scrollTop = 0; })()`,
                )
                .catch(() => {});
            } else {
              webview
                .executeJavaScript('window.scrollTo(0, 0)')
                .catch(() => {});
            }

            // ── Phase 4: Canvas 拼接（Blob + createImageBitmap 绕开 base64） ──
            const totalWidth = segments[0].srcWidth;
            const totalHeight = segments.reduce(
              (sum, seg) => sum + seg.cropHeight,
              0,
            );

            const canvas = document.createElement('canvas');
            canvas.width = totalWidth;
            canvas.height = totalHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              return {
                success: false,
                error: 'Canvas 创建失败',
                errorCode: 'CANVAS_ERROR',
              };
            }

            let drawY = 0;
            for (let i = 0; i < segments.length; i++) {
              const seg = segments[i];
              // eslint-disable-next-line no-await-in-loop
              const blob = new Blob([seg.buffer as BlobPart], {
                type: 'image/png',
              });
              // eslint-disable-next-line no-await-in-loop
              const bitmap = await createImageBitmap(blob);
              ctx.drawImage(
                bitmap,
                0,
                0,
                seg.srcWidth,
                seg.cropHeight,
                0,
                drawY,
                seg.srcWidth,
                seg.cropHeight,
              );
              drawY += seg.cropHeight;
              bitmap.close();
            }

            // 导出 PNG
            const finalDataUrl = canvas.toDataURL('image/png');
            const blob = await new Promise<Blob | null>((resolve) =>
              canvas.toBlob(resolve, 'image/png'),
            );
            if (!blob) {
              return {
                success: false,
                error: 'Canvas 导出失败',
                errorCode: 'CANVAS_ERROR',
              };
            }
            const arrayBuffer = await blob.arrayBuffer();
            const uint8Array = new Uint8Array(arrayBuffer);

            return {
              success: true,
              dataUrl: finalDataUrl,
              rawBuffer: uint8Array,
              width: totalWidth,
              height: totalHeight,
            };
          } catch (err) {
            // 异常回滚到顶部（同时尝试 window 和常见 SPA 容器）
            webview
              ?.executeJavaScript(
                `window.scrollTo(0, 0); try { ['#__next','#root','#app','main'].forEach(function(s){ var e=document.querySelector(s); if(e) e.scrollTop=0; }); } catch(e){}`,
              )
              .catch(() => {});
            const message = err instanceof Error ? err.message : String(err);
            return { success: false, error: message, errorCode: 'TIMEOUT' };
          }
        }, [canUseWebview, waitForWebviewIdle]);

      // 暴露方法给父组件
      useImperativeHandle(
        ref,
        () => ({
          reload,
          stop,
          goBack,
          goForward,
          loadURL,
          openDevTools,
          getURL,
          getTitle,
          enableElementSelection,
          disableElementSelection,
          isElementSelectionSupported,
          captureFullPage,
          isPageCaptureSupported,
          // info F37 新增：执行页面操作（注入脚本到 WebView）
          executePageAction: async (
            _action:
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
          ): Promise<unknown> => {
            const webview = webviewRef.current;
            if (!webview || !canUseWebview(webview)) {
              throw new Error('WEBVIEW_NOT_READY');
            }
            // info F37 安全修复：URL 协议白名单校验（仅允许 http/https，阻止 file:// 等敏感协议）
            const currentUrl = webview.getURL();
            if (
              currentUrl &&
              !currentUrl.startsWith('http://') &&
              !currentUrl.startsWith('https://')
            ) {
              throw new Error('CSP_BLOCKED: 当前页面协议不支持页面操作');
            }
            // info 等待 WebView 加载完成，覆盖页面导航中调用 executeJavaScript 的竞态
            // info（导航期间 guest 可能抛 Script failed to execute）
            const idle = await waitForWebviewIdle(webview);
            if (!idle) {
              // info 仍在加载：不阻断，仍尝试执行（部分页面永不触发 did-stop）
            }
            // info 通过 webview.executeJavaScript 注入操作脚本
            // info 与 captureFullPage 使用相同的 executeJavaScript 机制
            return webview.executeJavaScript(script);
          },
          // info 捕获 WebView 截图
          captureScreenshot,
          // info 获取 WebView DOM 元素
          getWebviewElement: (): Element | null => {
            return webviewRef.current;
          },
          getWebContentsId: (): number => {
            return webviewRef.current?.getWebContentsId() ?? 0;
          },
        }),
        [
          reload,
          stop,
          goBack,
          goForward,
          loadURL,
          openDevTools,
          getURL,
          getTitle,
          enableElementSelection,
          disableElementSelection,
          isElementSelectionSupported,
          captureFullPage,
          isPageCaptureSupported,
          canUseWebview,
          captureScreenshot,
          waitForWebviewIdle,
          webviewRef,
        ],
      );

      return (
        <WebViewWrapper $isActive={isActive}>
          <div ref={webviewContainerRef} className="w-full h-full" />
        </WebViewWrapper>
      );
    },
  ),
);

EdgeWebView.displayName = 'EdgeWebView';
