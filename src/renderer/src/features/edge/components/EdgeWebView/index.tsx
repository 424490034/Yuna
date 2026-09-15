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
import { OverlayDetector } from '../../utils/overlayDetector';
import type { CapturedElement } from '../AiSidebar/types';
import type { DeviceRequestPayload } from '../DevicePicker';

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

  /** 顶部让位高度（px）：查找条等顶部悬浮条打开时占位区域下移，原生视图同步让位 */
  topInset?: number;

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
    explicit?: boolean;
  }) => void;

  /** 证书信任/撤销操作（错误页「继续访问」与 Not Secure「撤销并关闭」触发） */
  onTrustCertificate?: (params: {
    trust: boolean;
    host: string;
    fingerprint: string;
  }) => void;

  /** 证书不可信态变更（did-navigate certificateError.hasTrustedException=false 时 true，驱动地址栏「不安全」指示） */
  onCertificateInsecureChange?: (insecure: boolean) => void;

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

  /** 设备选择请求（USB/串口/HID/蓝牙；渲染层弹选择浮层） */
  onDeviceRequest?: (payload: DeviceRequestPayload) => void;

  /** 设备候选列表热插拔刷新（请求进行中设备插拔） */
  onDeviceListUpdate?: (payload: DeviceRequestPayload) => void;

  /** 站点权限请求（渲染层弹 PermissionDialog，决策经 setPermissionDecision 回传） */
  onPermissionRequest?: (permission: string, requestingOrigin: string) => void;

  /** 页内查找结果计数（N/M 计数；finalUpdate=true 表示查找完成） */
  onFoundInPage?: (
    activeMatchOrdinal: number,
    matches: number,
    finalUpdate: boolean,
  ) => void;

  /** 缩放档位变更（did-navigate 重放后同步渲染层指示） */
  onZoomChange?: (zoomIndex: number) => void;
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

  /** 页内查找（返回 requestId；options 支持 matchCase/forward/recompute，对齐 VS Code） */
  findInPage: (text: string, options?: FindInPageOptions) => void;

  /** 停止页内查找（保留选区） */
  stopFindInPage: () => void;

  /** 信任证书（错误页「继续访问」触发，主进程信任后自动 reload） */
  trustCertificate: (host: string, fingerprint: string) => void;

  /** 撤销证书信任（Not Secure 指示器触发） */
  untrustCertificate: (host: string, fingerprint: string) => void;

  /** 设置缩放档位（17 档离散缩放，对齐 VS Code setBrowserZoomIndex） */
  setZoomIndex: (index: number) => void;

  /** 获取当前缩放档位 */
  getZoomIndex: () => Promise<number>;

  /** 获取当前选中文本 */
  getSelectedText: () => Promise<string>;

  /** 获取视图状态快照 */
  getState: () => Promise<Record<string, unknown>>;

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

// info 页内查找选项（对齐 VS Code IBrowserViewFindInPageOptions）
export interface FindInPageOptions {
  // info 区分大小写
  matchCase?: boolean;
  // info 查找方向（true=向下）
  forward?: boolean;
  // info true=重新计算全部匹配（新关键词）；false=继续上次查找（Enter 下一处）
  recompute?: boolean;
}

// info 加载失败/崩溃错误负载（对齐 edgeWebViewHost 的 ViewLastError）
export interface GuestLoadError {
  url: string;
  errorCode: number;
  errorDescription: string;
  // info 证书类错误详情（-200~-220 时附，对齐 VS Code certificateError 语义）
  certificateError?: {
    host: string;
    fingerprint: string;
    error: string;
    hasTrustedException: boolean;
    issuerName: string;
    subjectName: string;
    validStart?: number;
    validExpiry?: number;
  };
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
const WebViewWrapper = styled.div<{
  $isActive: boolean;
  $rightInset: number;
  $topInset: number;
}>`
  width: calc(100% - ${(props) => props.$rightInset}px);
  height: calc(100% - ${(props) => props.$topInset}px);
  margin-top: ${(props) => props.$topInset}px;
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

// info 错误页按钮组（证书页主/次按钮横排）
const ErrorActions = styled.div`
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 10px;
`;

// info 错误页次按钮（返回上一页）
const SecondaryButton = styled.button`
  padding: 8px 20px;
  border: 1px solid ${Color.BorderColor};
  border-radius: 4px;
  background: transparent;
  color: ${Color.TextColor};
  font-size: 14px;
  cursor: pointer;

  &:hover {
    background: ${Color.DisableBackground};
  }
`;

// info 证书详情表（错误/颁发者/使用者/有效期/指纹，对齐 VS Code cert-details-table）
const CertDetailsTable = styled.table`
  margin-top: 4px;
  max-width: 520px;
  border-collapse: collapse;
  font-size: 12px;
  color: ${Color.TextColor};

  td {
    padding: 4px 10px;
    border: 1px solid ${Color.BorderColor};
    word-break: break-all;
  }

  td:first-child {
    font-weight: 600;
    color: ${Color.TextGray};
    white-space: nowrap;
  }
`;

// info 占位截图铺底层（切 tab 时防白屏：主进程隐藏前留档的最近一帧作背景）
const PlaceholderLayer = styled.div<{ $visible: boolean; $image: string }>`
  position: absolute;
  inset: 0;
  z-index: 5;
  display: ${(props) => (props.$visible && props.$image ? 'block' : 'none')};
  background-color: ${Color.BackgroundPrimary};
  background-size: 100% 100%;
  background-repeat: no-repeat;
  background-image: url(${(props) => props.$image});
  pointer-events: none;
`;

// info 主进程 guest 事件通道（对齐 edgeWebViewHost 的 GUEST_EVENT_CHANNEL）
const GUEST_EVENT_CHANNEL = 'edge:guest-event';

// info 快照推送通道（与 edgeWebViewHost 的 PLACEHOLDER_SCREENSHOT_UPDATED_CHANNEL 保持一致）：
// info 主进程隐藏前截图留档完成后推送新快照，渲染层事件驱动刷新遮挡铺底
const PlaceholderScreenshotUpdatedChannel =
  'edge:placeholder-screenshot-updated';

// info 欢迎页容器（about:blank 新 tab 引导，对齐 VS Code browserWelcomeFeature）
const WelcomeLayer = styled.div`
  position: absolute;
  inset: 0;
  z-index: 8;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: ${Color.BackgroundPrimary};
  pointer-events: none;
`;

// info 欢迎页图标
const WelcomeIcon = styled.div`
  font-size: 56px;
  line-height: 1;
`;

// info 欢迎页标题
const WelcomeTitle = styled.div`
  font-size: 20px;
  font-weight: 600;
  color: ${Color.TextColor};
`;

// info 欢迎页副标题
const WelcomeSubtitle = styled.div`
  font-size: 13px;
  color: ${Color.TextGray};
`;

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
        topInset = 0,
        onTitleChange,
        onFaviconChange,
        onLoadingChange,
        onNavigationChange,
        onUrlChange,
        onNewTabRequest,
        onRecordVisit,
        onTrustCertificate,
        onCertificateInsecureChange,
        onElementSelected,
        onElementSelectionCancel,
        onKeyCommand,
        onDevToolsStateChange,
        onLoadError,
        onDeviceRequest,
        onDeviceListUpdate,
        onPermissionRequest,
        onFoundInPage,
        onZoomChange,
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
      const onTrustCertificateRef = useRef(onTrustCertificate);
      const onCertInsecureChangeRef = useRef(onCertificateInsecureChange);
      const onElementSelectedRef = useRef(onElementSelected);
      const onElementSelectionCancelRef = useRef(onElementSelectionCancel);
      const onKeyCommandRef = useRef(onKeyCommand);
      const onDevToolsStateChangeRef = useRef(onDevToolsStateChange);
      const onLoadErrorRef = useRef(onLoadError);
      const onDeviceRequestRef = useRef(onDeviceRequest);
      const onDeviceListUpdateRef = useRef(onDeviceListUpdate);
      const onPermissionRequestRef = useRef(onPermissionRequest);
      const onFoundInPageRef = useRef(onFoundInPage);
      const onZoomChangeRef = useRef(onZoomChange);

      // info 每次渲染同步回调镜像
      onTitleChangeRef.current = onTitleChange;
      onFaviconChangeRef.current = onFaviconChange;
      onLoadingChangeRef.current = onLoadingChange;
      onNavigationChangeRef.current = onNavigationChange;
      onUrlChangeRef.current = onUrlChange;
      onNewTabRequestRef.current = onNewTabRequest;
      onRecordVisitRef.current = onRecordVisit;
      onTrustCertificateRef.current = onTrustCertificate;
      onCertInsecureChangeRef.current = onCertificateInsecureChange;
      onElementSelectedRef.current = onElementSelected;
      onElementSelectionCancelRef.current = onElementSelectionCancel;
      onKeyCommandRef.current = onKeyCommand;
      onDevToolsStateChangeRef.current = onDevToolsStateChange;
      onLoadErrorRef.current = onLoadError;
      onDeviceRequestRef.current = onDeviceRequest;
      onDeviceListUpdateRef.current = onDeviceListUpdate;
      onPermissionRequestRef.current = onPermissionRequest;
      onFoundInPageRef.current = onFoundInPage;
      onZoomChangeRef.current = onZoomChange;

      // info 页面当前 URL/标题镜像（getURL/getTitle 代理返回值；guest 事件驱动更新）
      const currentUrlRef = useRef('');
      const currentTitleRef = useRef('');

      // info 当前加载错误快照（非空时渲染错误页 overlay）
      const [loadError, setLoadError] = useState<GuestLoadError | null>(null);
      // info 错误态镜像引用（bounds 可见性计算读取最新值，防错误期间 resize/重试误报可见）
      const loadErrorRef = useRef<GuestLoadError | null>(null);
      loadErrorRef.current = loadError;

      // info 占位截图 dataUrl（挂载时从主进程缓存拉取；null 时无铺底）
      const [placeholderImage, setPlaceholderImage] = useState<string | null>(
        null,
      );

      // info DOM 浮层遮挡检测器（激活 tab 才启用；对齐 VS Code BrowserOverlayManager）
      const overlayDetectorRef = useRef<OverlayDetector | null>(null);

      // info 浮层遮挡导致的隐藏态（区别于 tab 切换的 isActive=false：恢复时需拉截图铺底）
      const [overlayObscured, setOverlayObscured] = useState(false);
      // info 遮挡态镜像引用（ResizeObserver 闭包读取最新值，防止遮挡期间容器 resize 误报可见）
      const overlayObscuredRef = useRef(false);
      // info 遮挡铺底截图（遮挡瞬间的页面快照，浮层关闭期间原生视图不可见）
      const [obscuredSnapshot, setObscuredSnapshot] = useState<string | null>(
        null,
      );
      // info 快照时序令牌：拉取响应/主进程推送共用，迟到响应不覆盖更新数据
      const snapshotTokenRef = useRef(0);

      // info 挂载时拉取主进程占位截图缓存（切回 tab 立即铺底防白屏，对齐 VS Code lastScreenshot 初始化）
      useEffect(() => {
        let cancelled = false;
        void window.electron?.ipcRenderer
          .invokeMessage('edge:view-op', [tabId, 'getPlaceholderScreenshot'])
          .then((dataUrl: unknown) => {
            if (!cancelled && typeof dataUrl === 'string' && dataUrl) {
              setPlaceholderImage(dataUrl);
            }
          })
          .catch(() => {
            // info 视图未就绪（UI 建 tab 异步补建中）时无缓存可拉，静默跳过
          });
        return () => {
          cancelled = true;
        };
      }, [tabId]);

      // info 首帧渲染完成后清除铺底（原生视图接管显示；保留一帧防闪烁）
      useEffect(() => {
        if (!isActive) {
          return;
        }
        const clearTimer = window.setTimeout(
          () => setPlaceholderImage(null),
          150,
        );
        return () => {
          window.clearTimeout(clearTimer);
        };
      }, [isActive]);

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

      // info 有效可见态：激活 且 未被浮层遮挡 且 无加载错误
      // info （错误页是 DOM overlay，原生视图必须隐藏才能露出，否则被 guest 白页盖住）
      const isViewEffectivelyVisible = useCallback(() => {
        return isActive && !overlayObscuredRef.current && !loadErrorRef.current;
      }, [isActive]);

      // info 挂载后首报 bounds（配合主进程 hasBeenLaidOut 门控，视图就位后显示）。
      // info UI 建 tab 时主进程视图经 edge:ui-create-tab 异步补建，首报可能早于视图创建被丢弃，
      // info 增加两次延迟兜底重发（幂等：applyBounds 重复调用无害），覆盖视图创建晚于首报的时序
      useEffect(() => {
        reportViewBounds(isViewEffectivelyVisible());
        const retry1 = window.setTimeout(
          () => reportViewBounds(isViewEffectivelyVisible()),
          400,
        );
        const retry2 = window.setTimeout(
          () => reportViewBounds(isViewEffectivelyVisible()),
          1200,
        );
        const container = webviewContainerRef.current;
        if (!container || typeof ResizeObserver === 'undefined') {
          return () => {
            window.clearTimeout(retry1);
            window.clearTimeout(retry2);
          };
        }
        const observer = new ResizeObserver(() => {
          // info 遮挡/错误期间容器 resize 不上报可见（visible 语义由可见性 effect 统一管理）
          reportViewBounds(isViewEffectivelyVisible());
        });
        observer.observe(container);
        layoutObserverRef.current = observer;
        return () => {
          window.clearTimeout(retry1);
          window.clearTimeout(retry2);
          observer.disconnect();
          layoutObserverRef.current = null;
        };
      }, [reportViewBounds, isViewEffectivelyVisible]);

      // info 激活态切换时上报可见态（隐藏 tab 上报零尺寸 + visible:false）
      useEffect(() => {
        reportViewBounds(isViewEffectivelyVisible());
      }, [reportViewBounds, isViewEffectivelyVisible]);

      // info 浮层遮挡链路（与 VS Code _refreshOverlayObscured → screenshot → setVisible(false) 思路一致）：
      // info 遮挡出现：立即拉取主进程留档快照铺底（网页画面冻结而非闪纯色）→ 主进程隐藏前
      // info 截图完成后主动推送新快照（事件驱动）→ 浮层期间的页面像素由快照承担，
      // info DOM 浮层（权限弹窗/书签浮框/地址栏候选）不再被原生视图盖住
      // info 遮挡消失：上报可见恢复原生视图 → 延迟清快照（保留一帧防闪烁）
      useEffect(() => {
        if (!isActive) {
          // info 非激活 tab 不参与检测（浮层只可能遮挡当前激活视图）
          return;
        }
        // info detector 重建时复位遮挡态（防上次遮挡期间切走 tab 的残留状态导致视图持续隐藏）
        overlayObscuredRef.current = false;
        setOverlayObscured(false);
        // info 拉取主进程快照留档（立即调用拿旧缓存先铺底；主进程推送/兜底重试覆盖为新图）
        const pullSnapshot = (): void => {
          const token = ++snapshotTokenRef.current;
          void window.electron?.ipcRenderer
            .invokeMessage('edge:view-op', [tabId, 'getPlaceholderScreenshot'])
            .then((dataUrl: unknown) => {
              // info 期间已有推送更新则丢弃迟到响应（防旧图覆盖新图）
              if (token !== snapshotTokenRef.current) {
                return;
              }
              if (typeof dataUrl === 'string' && dataUrl) {
                setObscuredSnapshot(dataUrl);
              }
            })
            .catch(() => {
              // info 视图未就绪时静默跳过（浮层自身已可见，仅缺铺底）
            });
        };
        const detector = new OverlayDetector();
        overlayDetectorRef.current = detector;
        const detach = detector.onDidChange((obscured) => {
          // info 同步镜像引用（ResizeObserver 闭包读取；先于 setState 保证当次 resize 读到新值）
          overlayObscuredRef.current = obscured;
          setOverlayObscured(obscured);
          if (obscured) {
            // info 立即拉取（主进程 lastScreenshot 旧缓存，数毫秒返回先铺底）+ 兜底重试；
            // info 新截图由主进程完成后主动推送到达，无需猜测固定延迟
            pullSnapshot();
            window.setTimeout(pullSnapshot, 300);
          } else {
            // info 恢复可见后延迟清快照（令牌门控：期间重新遮挡拉到的新图不被过期清除误删）
            const clearToken = snapshotTokenRef.current;
            window.setTimeout(() => {
              if (clearToken === snapshotTokenRef.current) {
                setObscuredSnapshot(null);
              }
            }, 150);
          }
        });
        // info 订阅主进程快照推送（隐藏前截图完成后事件驱动刷新，消除纯色窗口期）
        const offPush = window.electron?.ipcRenderer.on<{
          tabId: string;
          dataUrl: string;
        }>(PlaceholderScreenshotUpdatedChannel, (payload) => {
          if (!payload || payload.tabId !== tabId) {
            return;
          }
          if (typeof payload.dataUrl !== 'string' || !payload.dataUrl) {
            return;
          }
          // info 推送即最新数据：令牌递增使在途拉取响应全部失效
          snapshotTokenRef.current += 1;
          setObscuredSnapshot(payload.dataUrl);
        });
        const container = webviewContainerRef.current;
        if (container) {
          detector.attach(container);
        }
        return () => {
          detach();
          offPush?.();
          detector.destroy();
          overlayDetectorRef.current = null;
        };
      }, [isActive, tabId]);

      // info 浮层遮挡/加载错误变化时同步视图可见态（独立 effect：与 bounds 上报解耦，避免重抖动）
      useEffect(() => {
        if (!isActive) {
          return;
        }
        // info visible 语义：isActive 且未被浮层遮挡且无加载错误；主进程隐藏路径自动截图留档
        // info 错误页是 DOM overlay：隐藏原生视图让 ErrorOverlay 露出（否则被 guest 白页盖住）
        reportViewBounds(isActive && !overlayObscured && !loadError);
      }, [isActive, overlayObscured, loadError, reportViewBounds]);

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
                // info 失败后的 stop-loading 也会补发 finish-load（Chromium 错误页同样触发完成），
                // info 携带 loadError 时保持错误态（否则错误页被瞬间清掉只剩空白页面）
                const finishError = data.loadError as
                  GuestLoadError | undefined;
                if (finishError) {
                  setLoadError(finishError);
                } else {
                  setLoadError(null);
                }
                onLoadingChangeRef.current?.(false);
                break;
              }
              case 'did-fail-load': {
                // info 加载失败不同步 URL/元信息（防 did-fail-load 回写死循环）
                onLoadingChangeRef.current?.(false);
                // info 主帧失败展示错误页（errorCode 非零时；-3 已在主进程过滤）
                const failCode =
                  typeof data.errorCode === 'number' ? data.errorCode : 0;
                if (failCode !== 0) {
                  const failError: GuestLoadError = {
                    url:
                      typeof data.url === 'string'
                        ? data.url
                        : currentUrlRef.current,
                    errorCode: failCode,
                    errorDescription:
                      typeof data.errorDescription === 'string'
                        ? data.errorDescription
                        : '加载失败',
                  };
                  // info 证书类错误透传证书详情（驱动信任提示 UI）
                  if (
                    data.certificateError &&
                    typeof data.certificateError === 'object'
                  ) {
                    failError.certificateError =
                      data.certificateError as GuestLoadError['certificateError'];
                  }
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
                  // info 导航即记录访问历史（对齐 VS Code did-navigate 记录时机）
                  // info explicit：地址栏/goBack 等用户主动导航（主进程标记，随事件消费）
                  onRecordVisitRef.current?.({
                    url: data.url,
                    title:
                      typeof data.title === 'string' ? data.title : undefined,
                    explicit: Boolean(data.explicit),
                  });
                }
                onNavigationChangeRef.current?.(
                  Boolean(data.canGoBack),
                  Boolean(data.canGoForward),
                );
                // info 缓存 canGoBack（错误页「返回上一页」按钮可用性）
                canGoBackRef.current = Boolean(data.canGoBack);
                // info 证书不可信态：https 且证书错误未恢复（对齐 VS Code Not Secure 指示数据源）
                {
                  const navCert = data.certificateError as
                    { hasTrustedException?: boolean } | undefined;
                  const insecure =
                    typeof data.url === 'string' &&
                    data.url.startsWith('https://') &&
                    Boolean(navCert) &&
                    navCert?.hasTrustedException === false;
                  onCertInsecureChangeRef.current?.(insecure);
                }
                break;
              }
              case 'did-navigate-in-page': {
                if (
                  data.isMainFrame !== false &&
                  typeof data.url === 'string' &&
                  data.url
                ) {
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
                    typeof data.disposition === 'string'
                      ? data.disposition
                      : 'new-window',
                  timestamp: Date.now(),
                });
                break;
              }
              // info 元素选择消息（主进程 console-message 转发，带前缀的消息在此解析）
              case 'console-message': {
                const msg =
                  typeof data.message === 'string' ? data.message : '';
                if (!msg.startsWith(ElementSelectionMessagePrefix)) {
                  break;
                }
                try {
                  const jsonStr = msg.slice(
                    ElementSelectionMessagePrefix.length,
                  );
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
                  url:
                    typeof data.url === 'string'
                      ? data.url
                      : currentUrlRef.current,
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
                onDevToolsStateChangeRef.current?.(
                  Boolean(data.isDevToolsOpen),
                );
                break;
              }
              // info 站点权限请求 → 渲染层弹 PermissionDialog（决策经 setPermissionDecision 回传）
              // info 空请求 = 主进程超时 settle 信号（渲染层同步关闭弹窗）
              case 'permission-request': {
                onPermissionRequestRef.current?.(
                  typeof data.permission === 'string' ? data.permission : '',
                  typeof data.requestingOrigin === 'string'
                    ? data.requestingOrigin
                    : '',
                );
                break;
              }
              // info 页内查找结果计数（FindBar N/M 显示；finalUpdate=true 查找完成）
              case 'found-in-page': {
                onFoundInPageRef.current?.(
                  typeof data.activeMatchOrdinal === 'number'
                    ? data.activeMatchOrdinal
                    : 0,
                  typeof data.matches === 'number' ? data.matches : 0,
                  data.finalUpdate !== false,
                );
                break;
              }
              // info 缩放档位变更（did-navigate 重放后同步渲染层缩放指示 pill）
              case 'zoom-change': {
                if (typeof data.zoomIndex === 'number') {
                  onZoomChangeRef.current?.(data.zoomIndex);
                }
                break;
              }
              // info 设备选择请求（USB/串口/HID/蓝牙 → 渲染层弹选择浮层）
              case 'device-request': {
                const devices = Array.isArray(data.devices)
                  ? (data.devices as DeviceRequestPayload['devices'])
                  : [];
                onDeviceRequestRef.current?.({
                  deviceType:
                    typeof data.deviceType === 'string'
                      ? (data.deviceType as DeviceRequestPayload['deviceType'])
                      : 'usb',
                  requestId:
                    typeof data.requestId === 'string' ? data.requestId : tabId,
                  devices,
                });
                break;
              }
              // info 设备候选列表热插拔刷新（浮层打开中设备插拔）
              case 'device-list-update': {
                const devices = Array.isArray(data.devices)
                  ? (data.devices as DeviceRequestPayload['devices'])
                  : [];
                onDeviceListUpdateRef.current?.({
                  deviceType:
                    typeof data.deviceType === 'string'
                      ? (data.deviceType as DeviceRequestPayload['deviceType'])
                      : 'usb',
                  requestId:
                    typeof data.requestId === 'string' ? data.requestId : tabId,
                  devices,
                });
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
          findInPage: (text: string, options?: FindInPageOptions) => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'findInPage',
              options ? { text, ...options } : text,
            ]);
          },
          trustCertificate: (host: string, fingerprint: string) => {
            onTrustCertificateRef.current?.({ trust: true, host, fingerprint });
          },
          untrustCertificate: (host: string, fingerprint: string) => {
            onTrustCertificateRef.current?.({
              trust: false,
              host,
              fingerprint,
            });
          },
          stopFindInPage: () => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'stopFindInPage',
            ]);
          },
          setZoomIndex: (index: number) => {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'setZoomIndex',
              index,
            ]);
          },
          getZoomIndex: () =>
            (window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'getZoomIndex',
            ]) as Promise<number>) ?? Promise.resolve(7),
          getSelectedText: () =>
            (window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'getSelectedText',
            ]) as Promise<string>) ?? Promise.resolve(''),
          getState: () =>
            (window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              tabId,
              'getState',
            ]) as Promise<Record<string, unknown>>) ?? Promise.resolve({}),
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

      // info 错误页后退主按钮（错误页显示期间点「返回上一页」）
      const handleErrorGoBack = useCallback(() => {
        void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
          tabId,
          'goBack',
        ]);
        setLoadError(null);
      }, [tabId]);

      // info 错误页「返回」可用性（did-navigate 缓存的 canGoBack）
      const canGoBackRef = useRef(false);

      // info 信任证书并重载（错误页「继续访问（不安全）」）
      const handleTrustCertificate = useCallback(() => {
        const cert = loadError?.certificateError;
        if (!cert) {
          return;
        }
        onTrustCertificateRef.current?.({
          trust: true,
          host: cert.host,
          fingerprint: cert.fingerprint,
        });
        setLoadError(null);
      }, [loadError]);

      // info 证书错误判定（-200~-220，对齐 VS Code isCertError）
      const isCertError =
        loadError !== null &&
        loadError.errorCode <= -200 &&
        loadError.errorCode >= -220 &&
        Boolean(loadError.certificateError);

      // info 证书有效期展示（毫秒 → 日期字符串）
      const formatCertDate = (ts?: number): string => {
        if (!ts) {
          return '-';
        }
        try {
          return new Date(ts).toLocaleString();
        } catch {
          return '-';
        }
      };

      // info 欢迎页判定（未开始任何导航的空视图显示引导，对齐 VS Code browserWelcomeFeature）
      const isWelcomePage = !currentUrlRef.current;

      return (
        <WebViewWrapper
          $isActive={isActive}
          $rightInset={rightInset}
          $topInset={topInset}
        >
          <div ref={webviewContainerRef} className="w-full h-full" />
          {/* info 铺底层：tab 切换用 placeholderImage，浮层遮挡期专用 obscuredSnapshot。
              两者不互相 fallback：遮挡初期未拉到新快照前显示纯色（避免过期旧图误导），
              恢复后 obscuredSnapshot 不再参与渲染（即使清除定时器异常也不会残留旧图） */}
          <PlaceholderLayer
            $visible={isActive}
            $image={
              overlayObscured
                ? (obscuredSnapshot ?? '')
                : (placeholderImage ?? '')
            }
          />
          {isWelcomePage && isActive ? (
            <WelcomeLayer>
              <WelcomeIcon>🌐</WelcomeIcon>
              <WelcomeTitle>Edge 浏览器</WelcomeTitle>
              <WelcomeSubtitle>
                在上方地址栏输入网址，或搜索关键词开始浏览
              </WelcomeSubtitle>
            </WelcomeLayer>
          ) : null}
          {loadError ? (
            <ErrorOverlay>
              <ErrorIcon>⚠️</ErrorIcon>
              <ErrorTitle>
                {isCertError ? '证书错误' : '无法访问此页面'}
              </ErrorTitle>
              <ErrorDetail>
                {isCertError
                  ? '您的连接不是私密连接'
                  : `${loadError.errorDescription}（${loadError.errorCode}）`}
              </ErrorDetail>
              {isCertError && loadError.certificateError ? (
                <CertDetailsTable>
                  <tbody>
                    <tr>
                      <td>错误</td>
                      <td>{loadError.certificateError.error || '-'}</td>
                    </tr>
                    <tr>
                      <td>颁发者</td>
                      <td>{loadError.certificateError.issuerName || '-'}</td>
                    </tr>
                    <tr>
                      <td>使用者</td>
                      <td>{loadError.certificateError.subjectName || '-'}</td>
                    </tr>
                    <tr>
                      <td>有效期</td>
                      <td>
                        {formatCertDate(loadError.certificateError.validStart)}
                        {' ~ '}
                        {formatCertDate(loadError.certificateError.validExpiry)}
                      </td>
                    </tr>
                    <tr>
                      <td>指纹</td>
                      <td>{loadError.certificateError.fingerprint}</td>
                    </tr>
                  </tbody>
                </CertDetailsTable>
              ) : null}
              <ErrorActions>
                {/* info 证书错误：主按钮「继续访问（不安全）」（信任后主进程自动 reload） */}
                {isCertError ? (
                  <RetryButton onClick={handleTrustCertificate}>
                    继续访问（不安全）
                  </RetryButton>
                ) : (
                  <RetryButton onClick={handleRetry}>重新加载</RetryButton>
                )}
                {canGoBackRef.current ? (
                  <SecondaryButton onClick={handleErrorGoBack}>
                    返回上一页
                  </SecondaryButton>
                ) : null}
              </ErrorActions>
            </ErrorOverlay>
          ) : null}
        </WebViewWrapper>
      );
    },
  ),
);

EdgeWebView.displayName = 'EdgeWebView';
