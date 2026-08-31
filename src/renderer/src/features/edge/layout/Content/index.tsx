import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { AiPanelLayout } from '../../../../components/ai/shared';
import type { CapturedElement } from '../../components/AiSidebar/types';
import { useWebViewControl } from '../../hooks/useWebViewControl';
import { useBookmarks } from '../../hooks/useBookmarks';
import { useEdgeHistory } from '../../hooks/useEdgeHistory';
import { AddressBar } from '../../components/AddressBar';
import { BookmarkBar } from '../../components/BookmarkBar';
import { BookmarkManager } from '../../components/BookmarkManager';
import { BookmarkPopover } from '../../components/BookmarkPopover';
import { DevicePicker } from '../../components/DevicePicker';
import type { DeviceRequestPayload } from '../../components/DevicePicker';
import { EdgeWebView, EdgeWebViewRef } from '../../components/EdgeWebView';
import { HistoryManager } from '../../components/HistoryManager';
import { PermissionDialog } from '../../components/PermissionDialog';
import type { PermissionRequestPayload } from '../../components/PermissionDialog';
import {
  BrowserTab,
  BookmarkLinkNode,
  BookmarkOpenDisposition,
  CreateTabParams,
  EdgeOmniboxSettings,
} from '../../types';

/**
 * Content 组件属性
 */
interface ElementSelectionControls {
  /** 当前页面是否支持元素选择 */
  isElementSelectionSupported: boolean;

  /** 启用元素选择 */
  enableElementSelection: () => boolean;

  /** 禁用元素选择 */
  disableElementSelection: () => void;

  /** F8 获取 EdgeWebView ref（用于整页分析） */
  getWebViewRef: () => EdgeWebViewRef | null;
}

interface ContentProps {
  /** 标签页列表 */
  tabs: BrowserTab[];

  /** 当前激活标签页 ID */
  activeTabId: string | null;

  /** 当前激活标签页 */
  activeTab: BrowserTab | null;

  /** 更新标签页 */
  updateTab: (tabId: string, updates: Partial<BrowserTab>) => void;

  /** 创建标签页 */
  createTab: (params?: CreateTabParams) => string | null | Promise<string | null>;

  /** 主页地址 */
  homeUrl?: string;

  /** 地址栏候选设置 */
  omniboxSettings?: EdgeOmniboxSettings;

  /** AI 侧栏内容（可选，传入后在 WebView 旁展示） */
  aiPanel?: React.ReactNode | ((controls: ElementSelectionControls) => React.ReactNode);

  /** AI 面板展开状态 */
  isAIPanelOpen?: boolean;

  /** AI 面板关闭回调 */
  onAIPanelClose?: () => void;

  /** 元素选择完成事件 */
  onElementSelected?: (element: CapturedElement) => void;

  /** 元素选择取消事件 */
  onElementSelectionCancel?: () => void;
}

/**
 * 内容容器
 */
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
  background-color: var(--background-primary);
  position: relative;
`;

/**
 * WebView 容器
 */
const WebViewContainer = styled.div`
  flex: 1;
  overflow: hidden;
  position: relative;
`;

/**
 * WebView浮层关闭遮罩
 */
const WebViewCloseLayer = styled.div`
  position: absolute;
  inset: 0;
  z-index: 20;
  background: transparent;
`;

// info 页内查找条容器（顶部悬浮，与 VS Code find bar 定位一致）
const FindBar = styled.div`
  position: absolute;
  top: 8px;
  right: 16px;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColor};
  box-shadow: 0 2px 8px ${Color.CardShadow};
`;

// info 查找输入框
const FindInput = styled.input`
  width: 200px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid ${Color.BorderColor};
  border-radius: 4px;
  outline: none;
  font-size: 13px;
  color: ${Color.TextColor};
  background: ${Color.BackgroundPrimary};

  &:focus {
    border-color: ${Color.Primary};
  }
`;

// info 查找条关闭按钮
const FindCloseButton = styled.button`
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: ${Color.TextGray};
  font-size: 16px;
  cursor: pointer;

  &:hover {
    background: ${Color.DisableBackground};
    color: ${Color.TextColor};
  }
`;

// info 查找区分大小写开关（Aa 切换，对齐 VS Code match case toggle）
const FindCaseToggle = styled.button<{ $active: boolean }>`
  min-width: 26px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid
    ${(props) => (props.$active ? Color.Primary : 'transparent')};
  border-radius: 4px;
  background: ${(props) =>
    props.$active ? Color.DisableBackground : 'transparent'};
  color: ${(props) => (props.$active ? Color.Primary : Color.TextGray)};
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    background: ${Color.DisableBackground};
  }
`;

// info 查找上/下一条按钮
const FindNavButton = styled.button`
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: ${Color.TextGray};
  font-size: 14px;
  cursor: pointer;

  &:hover {
    background: ${Color.DisableBackground};
    color: ${Color.TextColor};
  }
`;

// info 页内查找计数（N/M 显示，对齐 VS Code FindBar 计数）
const FindMatchCount = styled.span`
  font-size: 12px;
  color: ${Color.TextGray};
  white-space: nowrap;
  padding: 0 4px;
`;

/**
 * 内容组件
 * 负责渲染浏览器的主要内容区域
 */
export const Content = memo<ContentProps>(
  ({
    tabs,
    activeTabId,
    activeTab,
    updateTab,
    createTab,
    homeUrl = 'https://www.bing.com',
    omniboxSettings,
    aiPanel,
    isAIPanelOpen = false,
    onAIPanelClose,
    onElementSelected,
    onElementSelectionCancel,
  }) => {
    const [isBookmarkManagerOpen, setIsBookmarkManagerOpen] = useState(false);
    const [bookmarkDraftParentId, setBookmarkDraftParentId] = useState<
      string | null
    >(null);
    const [isBookmarkPopoverOpen, setIsBookmarkPopoverOpen] = useState(false);
    const [isBookmarkBarMenuOpen, setIsBookmarkBarMenuOpen] = useState(false);
    const [bookmarkBarCloseSignal, setBookmarkBarCloseSignal] = useState(0);
    const [isHistoryManagerOpen, setIsHistoryManagerOpen] = useState(false);

    // info 页内查找条状态
    const [isFindBarOpen, setIsFindBarOpen] = useState(false);
    const [findKeyword, setFindKeyword] = useState('');
    // info 查找区分大小写开关（对齐 VS Code showCommonFindToggles）
    const [findMatchCase, setFindMatchCase] = useState(false);
    // info DevTools 开关状态（同步 AddressBar 按钮激活态）
    const [isDevToolsOpen, setIsDevToolsOpen] = useState(false);

    // info 设备选择请求（主进程 device-request 事件驱动；非空时展示 DevicePicker 浮层）
    const [deviceRequest, setDeviceRequest] =
      useState<DeviceRequestPayload | null>(null);

    // info 站点权限请求（主进程 permission-request 事件驱动；非空时展示 PermissionDialog）
    const [permissionRequest, setPermissionRequest] =
      useState<PermissionRequestPayload | null>(null);

    // info 页内查找计数（N/M 显示；-1 表示尚未有结果）
    const [findMatchCount, setFindMatchCount] = useState(0);
    const [findMatchOrdinal, setFindMatchOrdinal] = useState(0);

    // info 当前缩放档位（-1 表示 100% 不显示指示；主进程 zoom-change/快捷键驱动）
    const [zoomIndex, setZoomIndexState] = useState(-1);

    // 初始化书签管理
    const {
      store,
      bookmarkBarItems,
      bookmarkItems,
      folderOptions,
      findBookmarkByUrl,
      saveBookmark,
      deleteNode,
      createFolder,
      reorderNodes,
      importBookmarks,
      exportBookmarks,
      getChildren,
    } = useBookmarks();

    // 初始化历史记录管理
    const {
      loading: historyLoading,
      keyword: historyKeyword,
      setKeyword: setHistoryKeyword,
      historyItems,
      refreshHistory,
      recordVisit,
      deleteHistoryItem,
      clearHistory,
      groupedHistoryItems,
    } = useEdgeHistory();

    // WebView 引用映射
    const webviewRefs = useRef<Map<string, EdgeWebViewRef>>(new Map());

    // URL 更新防抖映射：防止因 did-fail-load 等事件将 URL 回传形成循环
    const recentUrlUpdateRef = useRef<Map<string, number>>(new Map());

    // 当前页面收藏状态
    const activeBookmark = useMemo(() => {
      return activeTab ? findBookmarkByUrl(activeTab.url) : null;
    }, [activeTab, findBookmarkByUrl]);

    /**
     * 获取当前激活的 WebView 引用
     */
    const getActiveWebviewRef = useCallback(() => {
      if (!activeTabId) {
        return null;
      }

      return webviewRefs.current.get(activeTabId) || null;
    }, [activeTabId]);

    /**
     * 当前页面是否支持元素选择
     */
    const isElementSelectionSupported = useMemo(() => {
      const currentUrl = activeTab?.url || '';

      if (!currentUrl) {
        return false;
      }

      return !/^(chrome|edge|file|about):/i.test(currentUrl);
    }, [activeTab?.url]);

    /**
     * 启用当前 WebView 元素选择
     */
    const enableElementSelection = useCallback(() => {
      const webview = getActiveWebviewRef();

      if (!webview?.isElementSelectionSupported()) {
        return false;
      }

      webview.enableElementSelection();
      return true;
    }, [getActiveWebviewRef]);

    /**
     * 禁用当前 WebView 元素选择
     */
    const disableElementSelection = useCallback(() => {
      getActiveWebviewRef()?.disableElementSelection();
    }, [getActiveWebviewRef]);

    /**
     * 处理标题变更
     */
    const handleTitleChange = useCallback(
      (tabId: string) => (title: string) => {
        updateTab(tabId, { title });
      },
      [updateTab],
    );

    /**
     * 处理图标变更
     */
    const handleFaviconChange = useCallback(
      (tabId: string) => (favicon: string) => {
        updateTab(tabId, { favicon });
      },
      [updateTab],
    );

    /**
     * 处理加载状态变更
     */
    const handleLoadingChange = useCallback(
      (tabId: string) => (isLoading: boolean) => {
        updateTab(tabId, { isLoading });
      },
      [updateTab],
    );

    /**
     * 处理历史记录写入（explicit：地址栏/后退等用户主动导航，对齐 VS Code）
     */
    const handleRecordVisit = useCallback(
      (params: {
        url: string;
        title?: string;
        favicon?: string;
        explicit?: boolean;
      }) => {
        void recordVisit(params);
      },
      [recordVisit],
    );

    // info 证书信任/撤销（EdgeWebView 错误页「继续访问」与 Not Secure 撤销触发）
    const handleTrustCertificate = useCallback(
      (params: { trust: boolean; host: string; fingerprint: string }) => {
        if (!activeTabId) {
          return;
        }
        void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
          activeTabId,
          params.trust ? 'trustCertificate' : 'untrustCertificate',
          { host: params.host, fingerprint: params.fingerprint },
        ]);
      },
      [activeTabId],
    );

    /**
     * 处理导航状态变更
     */
    const handleNavigationChange = useCallback(
      (tabId: string) => (canGoBack: boolean, canGoForward: boolean) => {
        updateTab(tabId, { canGoBack, canGoForward });
      },
      [updateTab],
    );

    /**
     * 处理地址栏 URL 变更（用户提交导航）
     * 原生视图内核：除更新 Redux 外，必须驱动主进程视图 loadURL（渲染层无 <webview> 可自动跟随）
     */
    const handleUrlChange = useCallback(
      (url: string) => {
        if (!activeTabId) {
          return;
        }

        // info 地址栏回车是用户明确的导航意图：同 URL 也重新加载（失败重试/刷新语义）；
        // info 同 URL 去重仅用于 did-navigate 回写路径（handleWebViewUrlChange 防死循环），
        // info 此处去重会导致导航失败后重复提交被静默拦截（表现为「回车没跳转」）
        updateTab(activeTabId, { url });
        getActiveWebviewRef()?.loadURL(url);
      },
      [activeTabId, getActiveWebviewRef, updateTab],
    );

    /**
     * 处理 WebView URL 变更
     * 内置防抖机制：同一 tab 同一 URL 在 1 秒内不重复更新
     * 防止 did-fail-load 等事件将失败 URL 回传形成死循环加载
     */
    const handleWebViewUrlChange = useCallback(
      (tabId: string) => (url: string) => {
        const tab = tabs.find((item) => item.id === tabId);

        if (tab?.url === url) {
          return;
        }

        // URL 更新防抖：同一 tab 同一 URL 在 1 秒内跳过重复更新
        const now = Date.now();
        const urlKey = `${tabId}:${url}`;
        const lastUpdate = recentUrlUpdateRef.current.get(urlKey);

        if (lastUpdate && now - lastUpdate < 1000) {
          return;
        }

        // 清理过期记录（超过 5 秒的 key）
        recentUrlUpdateRef.current.forEach((time, key) => {
          if (now - time > 5000) {
            recentUrlUpdateRef.current.delete(key);
          }
        });

        recentUrlUpdateRef.current.set(urlKey, now);
        updateTab(tabId, { url });
      },
      [tabs, updateTab],
    );

    /**
     * 处理后退
     */
    const handleGoBack = useCallback(() => {
      getActiveWebviewRef()?.goBack();
    }, [getActiveWebviewRef]);

    /**
     * 处理前进
     */
    const handleGoForward = useCallback(() => {
      getActiveWebviewRef()?.goForward();
    }, [getActiveWebviewRef]);

    /**
     * 处理刷新或停止
     */
    const handleRefresh = useCallback(() => {
      if (activeTab?.isLoading) {
        getActiveWebviewRef()?.stop();
        return;
      }

      getActiveWebviewRef()?.reload();
    }, [activeTab?.isLoading, getActiveWebviewRef]);

    /**
     * 处理主页
     * 原生视图内核：同步驱动主进程视图 loadURL
     */
    const handleHome = useCallback(() => {
      if (activeTab?.url === homeUrl) {
        return;
      }

      if (activeTabId) {
        updateTab(activeTabId, { url: homeUrl });
        getActiveWebviewRef()?.loadURL(homeUrl);
      }
    }, [activeTab?.url, activeTabId, getActiveWebviewRef, homeUrl, updateTab]);

    /**
     * 处理打开开发者工具
     */
    const handleOpenDevTools = useCallback(() => {
      getActiveWebviewRef()?.openDevTools();
    }, [getActiveWebviewRef]);

    // info 查找条关闭回调：隐藏查找条并停止页内查找
    const handleCloseFindBar = useCallback(() => {
      setIsFindBarOpen(false);
      getActiveWebviewRef()?.stopFindInPage();
    }, [getActiveWebviewRef]);

    // info 查找输入/提交：非空执行页内查找（recompute 从头匹配），空值停止查找
    const handleFindInput = useCallback(
      (value: string, matchCase?: boolean) => {
        setFindKeyword(value);

        if (value) {
          getActiveWebviewRef()?.findInPage(value, {
            matchCase,
            forward: true,
            recompute: true,
          });
        } else {
          getActiveWebviewRef()?.stopFindInPage();
        }
      },
      [getActiveWebviewRef],
    );

    // info 查找下一条/上一条（Enter/Shift+Enter/F3/Shift+F3；recompute=false 继续上次查找）
    const handleFindNext = useCallback(
      (forward: boolean) => {
        if (!findKeyword) {
          return;
        }
        getActiveWebviewRef()?.findInPage(findKeyword, {
          matchCase: findMatchCase,
          forward,
          recompute: false,
        });
      },
      [findKeyword, findMatchCase, getActiveWebviewRef],
    );

    // info 打开查找条（选中文本预填，对齐 VS Code showFind → getSelectedText）
    const handleOpenFindBar = useCallback(() => {
      setIsFindBarOpen(true);
      // info 有选中文本且无换行时预填输入框（异步拉取，加载中返回空串）
      void getActiveWebviewRef()?.getSelectedText().then((selected) => {
        if (selected && !selected.includes('\n')) {
          setFindKeyword(selected);
          // info 预填后立即执行首次查找（recompute 全量匹配）
          getActiveWebviewRef()?.findInPage(selected, {
            matchCase: findMatchCase,
            forward: true,
            recompute: true,
          });
        }
      });
    }, [findMatchCase, getActiveWebviewRef]);

    // info Ctrl+F / Esc 全局监听（捕获阶段）：
    // info guest 页按键已被 EdgeWebView 回放为 document 合成 keydown（isTrusted=false），
    // info 本监听同时接收宿主与 guest 按键，实现 Ctrl+F 打开查找条、Esc 关闭
    useEffect(() => {
      // info keydown 事件处理器
      const handleKeyDown = (event: KeyboardEvent): void => {
        // info Ctrl+F（排除 Alt/Meta 组合）打开查找条（选中文本预填）
        if (
          event.ctrlKey &&
          !event.altKey &&
          !event.metaKey &&
          (event.key === 'f' || event.key === 'F')
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!isFindBarOpen) {
            handleOpenFindBar();
          }
          return;
        }

        // info Esc 关闭查找条并停止查找
        if (event.key === 'Escape' && isFindBarOpen) {
          event.preventDefault();
          event.stopPropagation();
          handleCloseFindBar();
        }
      };

      document.addEventListener('keydown', handleKeyDown, true);
      return () => {
        document.removeEventListener('keydown', handleKeyDown, true);
      };
    }, [handleCloseFindBar, handleOpenFindBar, isFindBarOpen]);

    // info 查找条打开期间 Enter/Shift+Enter/F3/Shift+F3（document 级捕获：输入框聚焦时仍可触发）
    useEffect(() => {
      if (!isFindBarOpen) {
        return;
      }
      const handleFindKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Enter' || event.key === 'F3') {
          event.preventDefault();
          event.stopPropagation();
          handleFindNext(!event.shiftKey);
        }
      };
      document.addEventListener('keydown', handleFindKeyDown, true);
      return () => {
        document.removeEventListener('keydown', handleFindKeyDown, true);
      };
    }, [handleFindNext, isFindBarOpen]);

    // info DevTools 开关状态回调（驱动 AddressBar 按钮激活态）
    const handleDevToolsStateChange = useCallback((isOpen: boolean) => {
      setIsDevToolsOpen(isOpen);
    }, []);

    // info 设备选择请求回调（主进程 device-request 事件 → 打开 DevicePicker 浮层）
    const handleDeviceRequest = useCallback(
      (payload: DeviceRequestPayload) => {
        setDeviceRequest(payload);
      },
      [],
    );

    // info 设备候选热插拔刷新回调（浮层打开中列表更新）
    const handleDeviceListUpdate = useCallback(
      (payload: DeviceRequestPayload) => {
        setDeviceRequest(payload);
      },
      [],
    );

    // info 用户选中设备/取消（deviceId 空串 = 取消）：回传主进程 selectDevice op 并关浮层
    const handleDeviceSelect = useCallback((deviceId: string) => {
      setDeviceRequest((current) => {
        if (current) {
          void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
            current.requestId,
            'selectDevice',
            deviceId,
          ]);
        }
        return null;
      });
    }, []);

    // info 关闭 DevicePicker 浮层（等价取消请求）
    const handleDevicePickerClose = useCallback(() => {
      handleDeviceSelect('');
    }, [handleDeviceSelect]);

    // info 站点权限请求回调（主进程 permission-request 事件 → 打开 PermissionDialog）
    // info 空请求 = 主进程超时 settle 信号：关闭弹窗不回传决策
    const handlePermissionRequest = useCallback(
      (permission: string, requestingOrigin: string) => {
        if (!permission && !requestingOrigin) {
          setPermissionRequest(null);
          return;
        }
        setPermissionRequest({ permission, requestingOrigin });
      },
      [],
    );

    // info 权限决策回传（setPermissionDecision op → 主进程 callback；remember=true 按站点记忆）
    // info 主进程按请求来源 tab 存 pending；permission-request 由激活 tab 推送，此处经 activeTabId 回传
    const handlePermissionDecide = useCallback(
      (granted: boolean, remember?: boolean) => {
        setPermissionRequest((current) => {
          if (current) {
            void window.electron?.ipcRenderer.invokeMessage('edge:view-op', [
              activeTabId ?? '',
              'setPermissionDecision',
              {
                granted,
                remember,
                permission: current.permission,
                requestingOrigin: current.requestingOrigin,
              },
            ]);
          }
          return null;
        });
      },
      [activeTabId],
    );

    // info 页内查找计数回调（found-in-page 事件 → 更新 N/M 计数）
    const handleFoundInPage = useCallback(
      (ordinal: number, matches: number) => {
        setFindMatchOrdinal(ordinal);
        setFindMatchCount(matches);
      },
      [],
    );

    // info 缩放档位变更回调（zoom-change 事件 → 更新 AddressBar 缩放指示）
    const handleZoomChange = useCallback((index: number) => {
      setZoomIndexState(index);
    }, []);

    // info 缩放步进（Ctrl+= / Ctrl+- 快捷键共用；direction 1 放大 / -1 缩小 / 0 重置）
    const handleZoomStep = useCallback(
      (direction: number) => {
        const webviewRef = getActiveWebviewRef();
        if (!webviewRef) {
          return;
        }
        if (direction === 0) {
          webviewRef.setZoomIndex(7);
          setZoomIndexState(7);
          return;
        }
        void webviewRef.getZoomIndex().then((current) => {
          // info VS Code 语义：放大/缩小在 17 档表内移动，边界停住
          const next = Math.min(
            16,
            Math.max(0, current + (direction > 0 ? 1 : -1)),
          );
          webviewRef.setZoomIndex(next);
          setZoomIndexState(next);
        });
      },
      [getActiveWebviewRef],
    );

    // info 缩放重置（AddressBar pill 点击 → 恢复 100%）
    const handleZoomReset = useCallback(() => {
      handleZoomStep(0);
    }, [handleZoomStep]);

    // info Ctrl+= / Ctrl+- / Ctrl+Numpad0 全局监听（捕获阶段；guest 按键已回放为合成 keydown）
    useEffect(() => {
      // info keydown 事件处理器（缩放快捷键）
      const handleZoomKeyDown = (event: KeyboardEvent): void => {
        if (!event.ctrlKey || event.altKey || event.metaKey) {
          return;
        }
        if (event.key === '=' || event.key === '+') {
          event.preventDefault();
          event.stopPropagation();
          handleZoomStep(1);
        } else if (event.key === '-' || event.key === '_') {
          event.preventDefault();
          event.stopPropagation();
          handleZoomStep(-1);
        } else if (event.key === '0' || event.code === 'Numpad0') {
          event.preventDefault();
          event.stopPropagation();
          handleZoomStep(0);
        }
      };
      document.addEventListener('keydown', handleZoomKeyDown, true);
      return () => {
        document.removeEventListener('keydown', handleZoomKeyDown, true);
      };
    }, [handleZoomStep]);

    /**
     * 打开书签
     * 原生视图内核：current 态同步驱动主进程视图 loadURL（new-tab/background 走 createTab 主进程建视图）
     */
    const handleOpenBookmark = useCallback(
      (bookmark: { url: string }, disposition: BookmarkOpenDisposition) => {
        if (disposition === 'new-tab' || disposition === 'background') {
          createTab({
            url: bookmark.url,
            background: disposition === 'background',
          });
          return;
        }

        if (activeTabId) {
          updateTab(activeTabId, { url: bookmark.url });
          getActiveWebviewRef()?.loadURL(bookmark.url);
        }
      },
      [activeTabId, createTab, getActiveWebviewRef, updateTab],
    );

    /**
     * 打开地址栏书签候选
     */
    const handleAddressBookmarkSelect = useCallback(
      (bookmark: BookmarkLinkNode) => {
        handleOpenBookmark(bookmark, 'current');
      },
      [handleOpenBookmark],
    );

    /**
     * 打开历史记录项
     */
    const handleOpenHistoryItem = useCallback(
      (historyItem: { url: string }, disposition: BookmarkOpenDisposition) => {
        handleOpenBookmark(historyItem, disposition);
        setIsHistoryManagerOpen(false);
      },
      [handleOpenBookmark],
    );

    /**
     * 初始化 WebView 控制
     */
    const { handleNewTabRequest } = useWebViewControl(createTab);

    /**
     * 切换当前页面收藏
     */
    const handleToggleBookmark = useCallback(() => {
      if (!activeTab) {
        return;
      }

      setBookmarkDraftParentId(activeBookmark?.parentId || store.bookmarkBarId);
      setIsBookmarkPopoverOpen(true);
    }, [activeBookmark?.parentId, activeTab, store.bookmarkBarId]);

    /**
     * 从书签抽屉添加当前页面
     */
    const handleAddCurrentTabFromManager = useCallback(() => {
      handleToggleBookmark();
      setIsBookmarkManagerOpen(false);
    }, [handleToggleBookmark]);

    /**
     * 打开书签管理
     */
    const handleOpenBookmarkManager = useCallback(() => {
      setBookmarkDraftParentId(store.bookmarkBarId);
      setIsBookmarkManagerOpen(true);
    }, [store.bookmarkBarId]);

    /**
     * 关闭书签浮框
     */
    const handleCloseBookmarkPopover = useCallback(() => {
      setIsBookmarkPopoverOpen(false);
    }, []);

    /**
     * 关闭WebView上方浮层
     */
    const handleCloseWebViewOverlays = useCallback(() => {
      setIsBookmarkPopoverOpen(false);
      setBookmarkBarCloseSignal((value) => value + 1);
    }, []);

    /**
     * 是否显示WebView关闭遮罩
     */
    const shouldShowWebViewCloseLayer = useMemo(() => {
      return isBookmarkPopoverOpen || isBookmarkBarMenuOpen;
    }, [isBookmarkBarMenuOpen, isBookmarkPopoverOpen]);

    // info 浮层让位宽度：书签管理(368px)/历史管理(420px)打开时收窄原生视图占位区，
    // info 原生 WebContentsView 经 bounds 上报同步让位，避免盖住浮层
    const webviewRightInset = useMemo(() => {
      if (isBookmarkManagerOpen) {
        return 368;
      }
      if (isHistoryManagerOpen) {
        return 420;
      }
      return 0;
    }, [isBookmarkManagerOpen, isHistoryManagerOpen]);

    // info AI 面板标题（动态显示当前网页标题）
    const aiPanelTitle = useMemo(() => {
      const pageTitle = activeTab?.title || activeTab?.url || '新标签页';
      return `Edge AI - ${pageTitle}`;
    }, [activeTab?.title, activeTab?.url]);

    // info 地址栏历史候选（本地全量 historyItems 过滤交给 AddressBar；上限 20 条避免全量传输）
    const addressHistoryItems = useMemo(() => {
      return historyItems.slice(0, 20).map((item) => ({
        id: item.id,
        url: item.url,
        title: item.title,
        favicon: item.favicon,
      }));
    }, [historyItems]);

    // info 地址栏历史候选选择（当前页打开）
    const handleAddressHistorySelect = useCallback(
      (item: { url: string }) => {
        handleOpenBookmark(item, 'current');
      },
      [handleOpenBookmark],
    );

    // info 证书不可信态（激活 tab 的 guest 推送 did-navigate certificateError 驱动；驱动地址栏「不安全」指示）
    const [isCertificateInsecure, setIsCertificateInsecure] = useState(false);

    // info 证书不可信态回调（仅激活 tab 生效；非激活 tab 事件忽略）
    const handleCertificateInsecureChange = useCallback(
      (tabId: string) => (insecure: boolean) => {
        if (tabId === activeTabId) {
          setIsCertificateInsecure(insecure);
        }
      },
      [activeTabId],
    );

    // info 切 tab 时重置不可信态（新 tab 的 did-navigate 会重新推送）
    useEffect(() => {
      setIsCertificateInsecure(false);
    }, [activeTabId]);

    // info 加载历史（地址栏历史候选数据源；keyword 变化时随 refreshHistory 稳定性自动重查）
    useEffect(() => {
      void refreshHistory();
    }, [refreshHistory]);

    /**
     * 元素选择控制器
     */
    const elementSelectionControls = useMemo<ElementSelectionControls>(
      () => ({
        isElementSelectionSupported,
        enableElementSelection,
        disableElementSelection,
        // info F8 新增：暴露 webview ref 给 AI 面板
        getWebViewRef: getActiveWebviewRef,
      }),
      [
        isElementSelectionSupported,
        enableElementSelection,
        disableElementSelection,
        getActiveWebviewRef,
      ],
    );

    /**
     * AI 面板渲染内容
     */
    const renderedAiPanel = useMemo(() => {
      if (typeof aiPanel === 'function') {
        return aiPanel(elementSelectionControls);
      }

      return aiPanel;
    }, [aiPanel, elementSelectionControls]);

    /**
     * 关闭书签管理
     */
    const handleCloseBookmarkManager = useCallback(() => {
      setIsBookmarkManagerOpen(false);
      setBookmarkDraftParentId(null);
    }, []);

    /**
     * 打开历史记录
     */
    const handleOpenHistoryManager = useCallback(() => {
      setIsHistoryManagerOpen(true);
      void refreshHistory();
    }, [refreshHistory]);

    /**
     * 关闭历史记录
     */
    const handleCloseHistoryManager = useCallback(() => {
      setIsHistoryManagerOpen(false);
    }, []);

    /**
     * 保存书签并关闭浮框
     */
    const handleSaveBookmarkPopover = useCallback(
      (params: {
        id?: string;
        title: string;
        url: string;
        parentId: string;
        icon?: string;
      }) => {
        saveBookmark(params);
        setIsBookmarkPopoverOpen(false);
        setBookmarkDraftParentId(params.parentId);
      },
      [saveBookmark],
    );

    /**
     * 浮框新建文件夹
     */
    const handleCreatePopoverFolder = useCallback(
      (params: { title: string; parentId: string }) => {
        return createFolder(params);
      },
      [createFolder],
    );

    /**
     * 导入书签
     */
    const handleImportBookmarks = useCallback(
      (htmlText: string) => importBookmarks({ htmlText }),
      [importBookmarks],
    );

    /**
     * 重排书签栏节点
     */
    const handleReorderBookmarkBar = useCallback(
      (orderedIds: string[]) => {
        reorderNodes(store.bookmarkBarId, orderedIds);
      },
      [reorderNodes, store.bookmarkBarId],
    );

    return (
      <ContentWrapper>
        {/* 地址栏 */}
        {activeTab && (
          <AddressBar
            url={activeTab.url}
            canGoBack={activeTab.canGoBack}
            canGoForward={activeTab.canGoForward}
            isLoading={activeTab.isLoading}
            bookmarkItems={bookmarkItems}
            historyItems={addressHistoryItems}
            onSelectHistory={handleAddressHistorySelect}
            omniboxSettings={omniboxSettings}
            isBookmarked={Boolean(activeBookmark)}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            onRefresh={handleRefresh}
            onHome={handleHome}
            onUrlChange={handleUrlChange}
            onSelectBookmark={handleAddressBookmarkSelect}
            onToggleBookmark={handleToggleBookmark}
            onOpenBookmarkManager={handleOpenBookmarkManager}
            onOpenHistoryManager={handleOpenHistoryManager}
            onOpenDevTools={handleOpenDevTools}
            isDevToolsOpen={isDevToolsOpen}
            zoomIndex={zoomIndex}
            onZoomReset={handleZoomReset}
            isCertificateInsecure={isCertificateInsecure}
          />
        )}

        {/* 书签栏 */}
        <BookmarkBar
          items={bookmarkBarItems}
          onOpenBookmark={handleOpenBookmark}
          onDeleteNode={deleteNode}
          onOpenManager={handleOpenBookmarkManager}
          onReorder={handleReorderBookmarkBar}
          getChildren={getChildren}
          closeSignal={bookmarkBarCloseSignal}
          onMenuOpenChange={setIsBookmarkBarMenuOpen}
        />

        <BookmarkPopover
          open={isBookmarkPopoverOpen}
          url={activeTab?.url || ''}
          title={activeTab?.title || activeTab?.url || '新标签页'}
          icon={activeTab?.favicon}
          bookmarkedNode={activeBookmark}
          bookmarkBarId={store.bookmarkBarId}
          folderOptions={folderOptions}
          getChildren={getChildren}
          onSaveBookmark={handleSaveBookmarkPopover}
          onCreateFolder={handleCreatePopoverFolder}
          onClose={handleCloseBookmarkPopover}
        />

        {/* WebView + AI 面板 */}
        {renderedAiPanel ? (
          <AiPanelLayout
            isPanelOpen={isAIPanelOpen}
            onPanelClose={onAIPanelClose ?? (() => {})}
            panelTitle={aiPanelTitle}
            aiPanel={renderedAiPanel}
            hideHeader
          >
            <WebViewContainer>
              {shouldShowWebViewCloseLayer && (
                <WebViewCloseLayer onClick={handleCloseWebViewOverlays} />
              )}
              {tabs.map((tab: BrowserTab) => (
                <EdgeWebView
                  key={tab.id}
                  tabId={tab.id}
                  url={tab.url}
                  isActive={tab.id === activeTabId}
                  rightInset={webviewRightInset}
                  topInset={isFindBarOpen ? 44 : 0}
                  onTitleChange={handleTitleChange(tab.id)}
                  onFaviconChange={handleFaviconChange(tab.id)}
                  onLoadingChange={handleLoadingChange(tab.id)}
                  onNavigationChange={handleNavigationChange(tab.id)}
                  onUrlChange={handleWebViewUrlChange(tab.id)}
                  onNewTabRequest={handleNewTabRequest}
                  onRecordVisit={handleRecordVisit}
                  onTrustCertificate={handleTrustCertificate}
                  onCertificateInsecureChange={handleCertificateInsecureChange(tab.id)}
                  onElementSelected={onElementSelected}
                  onElementSelectionCancel={onElementSelectionCancel}
                  onDevToolsStateChange={handleDevToolsStateChange}
                  onDeviceRequest={handleDeviceRequest}
                  onDeviceListUpdate={handleDeviceListUpdate}
                  onPermissionRequest={handlePermissionRequest}
                  onFoundInPage={handleFoundInPage}
                  onZoomChange={handleZoomChange}
                  ref={(ref) => {
                    if (ref) {
                      webviewRefs.current.set(tab.id, ref);
                    } else {
                      webviewRefs.current.delete(tab.id);
                    }
                  }}
                />
              ))}
              {isFindBarOpen && (
                <FindBar>
                  <FindCaseToggle
                    $active={findMatchCase}
                    onClick={() => setFindMatchCase((v) => !v)}
                    title="区分大小写"
                  >
                    Aa
                  </FindCaseToggle>
                  <FindInput
                    autoFocus
                    value={findKeyword}
                    placeholder="在页面中查找"
                    onChange={(e) => handleFindInput(e.target.value, findMatchCase)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        handleCloseFindBar();
                      }
                    }}
                  />
                  {findKeyword && findMatchCount > 0 ? (
                    <FindMatchCount>
                      {findMatchOrdinal || 1}/{findMatchCount}
                    </FindMatchCount>
                  ) : null}
                  <FindNavButton
                    onClick={() => handleFindNext(false)}
                    title="上一个（Shift+Enter）"
                  >
                    ↑
                  </FindNavButton>
                  <FindNavButton
                    onClick={() => handleFindNext(true)}
                    title="下一个（Enter）"
                  >
                    ↓
                  </FindNavButton>
                  <FindCloseButton onClick={handleCloseFindBar}>×</FindCloseButton>
                </FindBar>
              )}
              <BookmarkManager
                open={isBookmarkManagerOpen}
                bookmarkBarId={store.bookmarkBarId}
                draftParentId={bookmarkDraftParentId || store.bookmarkBarId}
                bookmarkItems={bookmarkItems}
                getChildren={getChildren}
                onDeleteNode={deleteNode}
                onOpenBookmark={handleOpenBookmark}
                onReorder={reorderNodes}
                onImportBookmarks={handleImportBookmarks}
                onExportBookmarks={exportBookmarks}
                onAddCurrentTab={handleAddCurrentTabFromManager}
                onClose={handleCloseBookmarkManager}
              />
              <HistoryManager
                open={isHistoryManagerOpen}
                loading={historyLoading}
                keyword={historyKeyword}
                groupedHistoryItems={groupedHistoryItems}
                onKeywordChange={setHistoryKeyword}
                onRefreshHistory={refreshHistory}
                onOpenHistoryItem={handleOpenHistoryItem}
                onDeleteHistoryItem={deleteHistoryItem}
                onClearHistory={clearHistory}
                onClose={handleCloseHistoryManager}
              />
              <DevicePicker
                request={deviceRequest}
                onSelect={handleDeviceSelect}
                onClose={handleDevicePickerClose}
              />
              <PermissionDialog
                request={permissionRequest}
                onDecide={handlePermissionDecide}
              />
            </WebViewContainer>
          </AiPanelLayout>
        ) : (
          <WebViewContainer>
            {shouldShowWebViewCloseLayer && (
              <WebViewCloseLayer onClick={handleCloseWebViewOverlays} />
            )}
            {tabs.map((tab: BrowserTab) => (
              <EdgeWebView
                key={tab.id}
                tabId={tab.id}
                url={tab.url}
                isActive={tab.id === activeTabId}
                rightInset={webviewRightInset}
                topInset={isFindBarOpen ? 44 : 0}
                onTitleChange={handleTitleChange(tab.id)}
                onFaviconChange={handleFaviconChange(tab.id)}
                onLoadingChange={handleLoadingChange(tab.id)}
                onNavigationChange={handleNavigationChange(tab.id)}
                onUrlChange={handleWebViewUrlChange(tab.id)}
                onNewTabRequest={handleNewTabRequest}
                onRecordVisit={handleRecordVisit}
                onTrustCertificate={handleTrustCertificate}
                onCertificateInsecureChange={handleCertificateInsecureChange(tab.id)}
                onDevToolsStateChange={handleDevToolsStateChange}
                onDeviceRequest={handleDeviceRequest}
                onDeviceListUpdate={handleDeviceListUpdate}
                onPermissionRequest={handlePermissionRequest}
                onFoundInPage={handleFoundInPage}
                onZoomChange={handleZoomChange}
                ref={(ref) => {
                  if (ref) {
                    webviewRefs.current.set(tab.id, ref);
                  } else {
                    webviewRefs.current.delete(tab.id);
                  }
                }}
              />
            ))}
            {isFindBarOpen && (
              <FindBar>
                <FindCaseToggle
                  $active={findMatchCase}
                  onClick={() => setFindMatchCase((v) => !v)}
                  title="区分大小写"
                >
                  Aa
                </FindCaseToggle>
                <FindInput
                  autoFocus
                  value={findKeyword}
                  placeholder="在页面中查找"
                  onChange={(e) => handleFindInput(e.target.value, findMatchCase)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      handleCloseFindBar();
                    }
                  }}
                />
                {findKeyword && findMatchCount > 0 ? (
                  <FindMatchCount>
                    {findMatchOrdinal || 1}/{findMatchCount}
                  </FindMatchCount>
                ) : null}
                <FindNavButton
                  onClick={() => handleFindNext(false)}
                  title="上一个（Shift+Enter）"
                >
                  ↑
                </FindNavButton>
                <FindNavButton
                  onClick={() => handleFindNext(true)}
                  title="下一个（Enter）"
                >
                  ↓
                </FindNavButton>
                <FindCloseButton onClick={handleCloseFindBar}>×</FindCloseButton>
              </FindBar>
            )}
            <BookmarkManager
              open={isBookmarkManagerOpen}
              bookmarkBarId={store.bookmarkBarId}
              draftParentId={bookmarkDraftParentId || store.bookmarkBarId}
              bookmarkItems={bookmarkItems}
              getChildren={getChildren}
              onDeleteNode={deleteNode}
              onOpenBookmark={handleOpenBookmark}
              onReorder={reorderNodes}
              onImportBookmarks={handleImportBookmarks}
              onExportBookmarks={exportBookmarks}
              onAddCurrentTab={handleAddCurrentTabFromManager}
              onClose={handleCloseBookmarkManager}
            />
            <HistoryManager
              open={isHistoryManagerOpen}
              loading={historyLoading}
              keyword={historyKeyword}
              groupedHistoryItems={groupedHistoryItems}
              onKeywordChange={setHistoryKeyword}
              onRefreshHistory={refreshHistory}
              onOpenHistoryItem={handleOpenHistoryItem}
              onDeleteHistoryItem={deleteHistoryItem}
              onClearHistory={clearHistory}
              onClose={handleCloseHistoryManager}
            />
            <DevicePicker
              request={deviceRequest}
              onSelect={handleDeviceSelect}
              onClose={handleDevicePickerClose}
            />
            <PermissionDialog
              request={permissionRequest}
              onDecide={handlePermissionDecide}
            />
          </WebViewContainer>
        )}
      </ContentWrapper>
    );
  },
);

Content.displayName = 'Content';
