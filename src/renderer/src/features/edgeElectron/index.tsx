import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ConfigProvider, theme as antdTheme } from 'antd';
import { XProvider } from '@ant-design/x';
import { useUserThemeContext } from '../../providers/userThemeConfig';
import { Theme } from '../../consts/theme';
import styled from 'styled-components';
import {
  EDGE_ELECTRON_DEFAULT_SETTINGS,
  EdgeElectronSettingsDTO,
} from '../../../../main/utils/nodeServer/types/edge/settings';
import {
  useEdgeElectronSettingsQuery,
  useEdgeElectronSettingsUpdate,
} from '../../apis/edge/settings';
import { Content } from '../edge/layout';
import { useTabManager } from '../edge/hooks/useTabManager';
import { ElectronResizeHandles } from './components/ElectronResizeHandles';
import { ElectronSettingsPage } from './components/ElectronSettingsPage';
import { ElectronTitleBar } from './components/ElectronTitleBar';
import { EdgeElectronPageKey } from './types';
import { AiSidebar } from '../edge/components/AiSidebar';
import { AiToggleButton } from '../edge/components/AiSidebar/components/AiToggleButton';
import { useEdgeAiPanel } from '../edge/components/AiSidebar/hooks/useEdgeAiPanel';
import { useTabContext } from '../edge/components/AiSidebar/hooks/useTabContext';
import { readEdgeYunaProbe } from '../edge/components/AiSidebar/utils/edgeYunaProbe';
import {
  hasUnifiedStreamSender,
  sendViaUnifiedStream,
} from '../../components/ai/shared/transport/unifiedStreamSender';
import { buildEdgeE2EDiagnostics } from './utils/e2eDiagnostics';
import type { EdgeWebViewRef } from '../edge/components/EdgeWebView';

// ─── E2E UI 自检引导（模块级，仅检测到 <body data-yuna-e2e-probe> 标记时启用；生产零影响）───
// info 与 React 生命周期解耦：Edge 窗口路由 import 本文件即开始轮询，避免 effect 挂载时序/
// info 守卫值未满足导致引导不触发。检测到「标记 + 抽屉真正展开（AIPanel data-e2e=ai-panel-open）」
// info 即经应用真实发送 API 自动发起对话（等价用户打开抽屉→输入→发送），供 E2E 在真实网页验证。
interface E2EGuideSender {
  // info 真实发送（handleSendMessage，首问自动建会）；capabilities 透传（如 permissionMode）
  send: (
    message: string,
    capabilities?: Record<string, unknown>,
  ) => Promise<void>;
  // info 取旧 Edge 会话 id（保持既有 harness/诊断字段语义）
  getActiveSessionId: () => string;
  // info 取当前 yuna 线程 id（新增字段，供 yuna 线程消息查询）
  getYunaThreadId: () => string;
  // info 发送前诊断快照（yuna 流式/线程状态，定位 sendMessage 静默失败）
  getDiagnostics: () => string;
}

// info 模块级引导状态（单例）
const e2eGuideState: {
  sender: E2EGuideSender | null;
  fired: boolean;
  interval: number | null;
} = { sender: null, fired: false, interval: null };

// info 注册引导发送器（组件每次渲染调用，覆盖为最新引用）并启动轮询 watcher（仅首次）
function installE2EGuideSender(sender: E2EGuideSender): void {
  // info 模块加载标记：确认本文件被 Edge 窗口路由实际执行（供 E2E 诊断）
  const mw = window as unknown as {
    __YUNA_EDGE_PAGE_MODULE_LOADED__?: number;
  };
  mw.__YUNA_EDGE_PAGE_MODULE_LOADED__ =
    (mw.__YUNA_EDGE_PAGE_MODULE_LOADED__ ?? 0) + 1;

  // info E2E 探针信号统一走 <body> data 属性（DOM 跨执行世界共享，规避页面 evaluate
  // info 落入隔离世界导致 window 标记互不可见的问题）
  const probeAttr = (): string =>
    document.body.getAttribute('data-yuna-e2e-probe') ?? '';
  const setAttr = (name: string, value: string): void => {
    document.body.setAttribute(name, value);
  };

  e2eGuideState.sender = sender;
  if (e2eGuideState.interval) return;
  e2eGuideState.interval = window.setInterval(() => {
    if (e2eGuideState.fired) return;
    const probe = probeAttr() === '1';
    const drawerOpen =
      document.querySelector('[data-e2e="ai-panel-open"]') !== null;
    if (!probe || !drawerOpen || !e2eGuideState.sender) {
      setAttr(
        'data-yuna-e2e-trace',
        `module-guide:probe=${probe}:open=${drawerOpen}:sender=${e2eGuideState.sender !== null}`,
      );
      return;
    }
    e2eGuideState.fired = true;
    setAttr('data-yuna-e2e-trace', 'module-guide:firing');
    // info 组合调用指令：打开百度 → 定位搜索输入框输入关键词 → 提交搜索 → 读取结果 → 总结。
    // info 明确要求必须完成输入与提交，避免模型只打开页面不搜索
    const message =
      '请按以下步骤操作真实网页并最终用中文总结：\n' +
      '1. 打开 https://www.baidu.com（若当前不在百度，请先导航到百度首页）。\n' +
      '2. 等待页面加载后，在页面顶部的搜索输入框中输入关键词 "Edge浏览器 E2E测试"（使用输入工具，不要用代码注入）。\n' +
      '3. 点击搜索框旁的"百度一下"按钮或按回车提交搜索。\n' +
      '4. 等待搜索结果加载，读取结果页。\n' +
      '5. 最后总结前 3 条搜索结果的标题，每条一行。\n' +
      '请务必完成第 2 步的输入与第 3 步的提交，不要只打开页面不搜索。';
    const senderRef = e2eGuideState.sender;
    // info 发送前复位诊断标记，避免跨运行残留误命中
    setAttr('data-yuna-e2e-sent', '');
    setAttr('data-yuna-e2e-error', '');
    setAttr('data-yuna-e2e-session', '');
    setAttr('data-yuna-e2e-yuna-thread', '');
    setAttr('data-yuna-e2e-diag', senderRef.getDiagnostics());
    // info 透传 permissionMode=auto：模型调用工具时自动放行（与 E2E L1 一致）。
    // info 缺省无权限模式会触发工具审批，无人审批则流挂起 → 「正在连接服务器/长时间未响应」
    void senderRef
      .send(message, { permissionMode: 'auto' })
      .then(() => {
        setAttr('data-yuna-e2e-trace', 'module-guide:resolved');
        // info 发送已提交：activeSessionId 状态异步落定，轮询读取（最多 3s）后记录会话 id
        // info 每次读 e2eGuideState.sender 取最新注册的闭包（避免捕获到发送前的陈旧引用）
        const deadline = Date.now() + 3000;
        const pollSession = (): void => {
          const sid = e2eGuideState.sender?.getActiveSessionId() ?? '';
          // info yuna 线程 id 与新诊断字段同步写回（旧 harness 仍读 session 字段）
          const yunaThreadId = e2eGuideState.sender?.getYunaThreadId() ?? '';
          if (yunaThreadId) {
            setAttr('data-yuna-e2e-yuna-thread', yunaThreadId);
          }
          if (sid) {
            setAttr('data-yuna-e2e-session', sid);
            setAttr('data-yuna-e2e-sent', '1');
            setAttr('data-yuna-e2e-trace', 'module-guide:sent');
            // eslint-disable-next-line no-console
            console.log('[e2e-ui-probe] 已发起对话, 会话=', sid);
            return;
          }
          if (Date.now() < deadline) {
            window.setTimeout(pollSession, 200);
          } else {
            setAttr('data-yuna-e2e-sent', '1');
            setAttr('data-yuna-e2e-trace', 'module-guide:sent:no-session');
            // eslint-disable-next-line no-console
            console.warn('[e2e-ui-probe] 已发起但未取到会话 id');
          }
        };
        window.setTimeout(pollSession, 200);
      })
      .catch((err: unknown) => {
        setAttr('data-yuna-e2e-trace', 'module-guide:rejected');
        setAttr(
          'data-yuna-e2e-error',
          err instanceof Error ? err.message : String(err),
        );
        // eslint-disable-next-line no-console
        console.warn('[e2e-ui-probe] 发起对话失败:', err);
      });
  }, 500);
}

/** Edge Electron 浏览器页面 */
export const EdgeElectronPage = () => {
  // info 主题切换
  const { theme: userTheme } = useUserThemeContext();
  const algorithm = userTheme === Theme.Dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm;

  /** 窗口是否最大化 */
  const [isMaximized, setIsMaximized] = useState(false);

  /** 当前页面键 */
  const [pageKey, setPageKey] = useState<EdgeElectronPageKey>(
    EdgeElectronPageKey.Browser,
  );

  /** Edge Electron 设置 */
  const [settings, setSettings] = useState<EdgeElectronSettingsDTO>(
    EDGE_ELECTRON_DEFAULT_SETTINGS,
  );

  /** 设置是否加载完成 */
  const [settingsReady, setSettingsReady] = useState(false);

  /** 查询Edge Electron设置 */
  const [, querySettings] = useEdgeElectronSettingsQuery();

  /** 查询Edge Electron设置引用 */
  const querySettingsRef = React.useRef(querySettings);

  /** 更新Edge Electron设置 */
  const [{ loading: settingsSaving }, updateSettings] =
    useEdgeElectronSettingsUpdate();

  querySettingsRef.current = querySettings;

  /** 标签页状态管理 */
  const {
    tabs,
    activeTabId,
    activeTab,
    createTab,
    closeTab,
    switchTab,
    updateTab,
  } = useTabManager();

  /** 创建标签页引用 */
  const createTabRef = React.useRef(createTab);

  createTabRef.current = createTab;

  /** 关闭标签页引用（主进程 edge:close-tab 联动） */
  const closeTabRef = React.useRef(closeTab);

  closeTabRef.current = closeTab;

  /** 切换标签页引用（主进程 edge:switch-tab 联动） */
  const switchTabRef = React.useRef(switchTab);

  switchTabRef.current = switchTab;

  // info AI 面板状态
  const { tabInfo } = useTabContext({ activeTab });

  // info F8 获取 webview ref 的方法（通过 Content 组件 controls 暴露）
  const getWebViewRefRef = React.useRef<() => EdgeWebViewRef | null>(
    () => null,
  );

  const {
    isPanelOpen,
    openPanel,
    closePanel,
    conversationSessions,
    sendExtraBody,
    selectionMode,
    selectedElement,
    startElementSelection,
    cancelElementSelection,
    captureElement,
    clearElement,
    handleManualScreenshot,
  } = useEdgeAiPanel({
    tabInfo,
    getWebViewRef: () => {
      // info 返回完整 EdgeWebViewRef，供 AiSidebar 的页面操作/感知 IPC 使用
      return getWebViewRefRef.current();
    },
  });

  // info 截图入口读取当前 WebView 引用（稳定引用，供侧栏截图落盘使用）
  const getWebViewRef = useCallback(() => getWebViewRefRef.current(), []);

  // info 注册 E2E 引导发送器（模块级 watcher 已启动；每次渲染覆盖为最新引用）
  installE2EGuideSender({
    // info 发送经共享层注册点（unifiedStreamSender）：V2ChatContentChat 独立模式挂载时注册，
    // info capabilities（permissionMode 等）与组件内发送走同一合并语义；会话未就绪时静默忽略
    send: (message, capabilities?) =>
      Promise.resolve(
        sendViaUnifiedStream(
          message,
          document.body.getAttribute('data-yuna-e2e-model') ?? undefined,
          capabilities,
        ),
      ),
    // info 旧会话 id 保持既有语义（E2E harness 的 /edge/ai/sessions/get 仍可定位）
    getActiveSessionId: () => readEdgeYunaProbe().legacySessionId,
    // info yuna 线程 id 单独输出，供 harness 查询 yuna 线程消息
    getYunaThreadId: () => readEdgeYunaProbe().yunaThreadId,
    getDiagnostics: () =>
      JSON.stringify(
        buildEdgeE2EDiagnostics({
          probe: readEdgeYunaProbe(),
          senderReady: hasUnifiedStreamSender(),
        }),
      ),
  });

  /** 创建新标签页 */
  const handleCreateTab = useCallback(() => {
    createTab({ url: settings.homeUrl });
    setPageKey(EdgeElectronPageKey.Browser);
  }, [createTab, settings.homeUrl]);

  /** 创建标签页并返回浏览器页 */
  const handleCreateContentTab = useCallback(
    async (params?: Parameters<typeof createTab>[0]) => {
      const tabId = await createTab(params);
      setPageKey(EdgeElectronPageKey.Browser);
      return tabId;
    },
    [createTab],
  );

  /** 返回浏览器页 */
  const handleBackToBrowser = useCallback(() => {
    setPageKey(EdgeElectronPageKey.Browser);
  }, []);

  /** 切换页面键 */
  const handlePageKeyChange = useCallback(
    (nextPageKey: EdgeElectronPageKey) => {
      setPageKey(nextPageKey);
    },
    [],
  );

  /**
   * 顶栏 tab 点击：切回浏览器页并激活对应 tab
   * （设置页中点击 tab 也应返回浏览器页，否则表现为「点击无反应」）
   */
  const handleSwitchTab = useCallback(
    (tabId: string) => {
      setPageKey(EdgeElectronPageKey.Browser);
      switchTab(tabId);
    },
    [switchTab],
  );

  /** 修改Edge Electron设置 */
  const handleSettingsChange = useCallback(
    async (data: Partial<EdgeElectronSettingsDTO>) => {
      const response = await updateSettings({
        data: {
          data,
        },
      });

      setSettings(response.data.data);
    },
    [updateSettings],
  );

  /** 初始化默认标签页 */
  const defaultTabInitializedRef = React.useRef(false);

  /** 初始化Edge Electron设置 */
  useEffect(() => {
    void querySettingsRef
      .current()
      .then((response) => {
        setSettings(response.data.data);
      })
      .catch(() => {
        setSettings(EDGE_ELECTRON_DEFAULT_SETTINGS);
      })
      .finally(() => {
        setSettingsReady(true);
      });
  }, []);

  // info 页面卸载兜底：reload/关窗时 React 卸载清理不可靠（cleanup 不执行），
  // info beforeunload 中同步通知主进程销毁挂载在当前窗口的全部原生视图
  // info （防孤儿视图白屏盖住页面；与内部 EdgePage 同步的兜底链路）
  useEffect(() => {
    const handleBeforeUnload = () => {
      window.electron?.ipcRenderer.sendMessage('edge:page-unload');
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  useEffect(() => {
    if (!settingsReady) {
      return;
    }

    if (tabs.length === 0 && !defaultTabInitializedRef.current) {
      defaultTabInitializedRef.current = true;
      createTabRef.current({ url: settings.homeUrl });
      return;
    }

    if (tabs.length > 0) {
      defaultTabInitializedRef.current = true;
    }
  }, [settings.homeUrl, settingsReady, tabs.length]);

  // info 主进程原生视图内核：AI agent 建视图后通知渲染层 Redux 新增占位 tab
  // info 注意：agent 建视图走主进程 createTab（含 tabId），渲染层直接采用该 tabId 建 Redux 条目
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on<{
      tabId: string;
      url: string;
      background: boolean;
    }>('edge:create-tab', (data) => {
      const exists = tabs.some((tab) => tab.id === data.tabId);
      if (exists) {
        return;
      }
      createTabRef.current({
        url: data.url,
        background: data.background,
        tabId: data.tabId,
      });
    });
    return () => {
      cleanup?.();
    };
  }, [tabs]);

  // info 主进程销毁视图（agent close_tab）后同步移除渲染层 Redux tab
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on<{ tabId: string }>(
      'edge:close-tab',
      (data) => {
        closeTabRef.current(data.tabId);
      },
    );
    return () => {
      cleanup?.();
    };
  }, []);

  // info 主进程切换视图（agent switch_tab）后同步渲染层激活态
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on<{ tabId: string }>(
      'edge:switch-tab',
      (data) => {
        switchTabRef.current(data.tabId);
      },
    );
    return () => {
      cleanup?.();
    };
  }, []);

  // info AI 工具栏按钮
  const toolbarSlot = useMemo(() => {
    return (
      <AiToggleButton
        active={isPanelOpen}
        onClick={isPanelOpen ? closePanel : openPanel}
      />
    );
  }, [isPanelOpen, openPanel, closePanel]);

  /** 当前页面组件 */
  const currentPage = useMemo(() => {
    return {
      [EdgeElectronPageKey.Browser]: (
        <ConfigProvider theme={{ algorithm }}>
          <XProvider theme={{ algorithm }}>
            <Content
              tabs={tabs}
              activeTabId={activeTabId}
              activeTab={activeTab}
              updateTab={updateTab}
              createTab={handleCreateContentTab}
              homeUrl={settings.homeUrl}
              omniboxSettings={{
                ...settings,
                // info DTO 字段名映射：defaultSearchProvider → omnibox searchProvider
                searchProvider: settings.defaultSearchProvider,
              }}
              aiPanel={(controls) => {
                // info F8 同步 webview ref 给 useEdgeAiPanel
                // info 注：controls.getWebViewRef 是 useMemo 稳定引用（来自 Content 的 elementSelectionControls）
                // info 此处仅做 ref.current 赋值（不触发重渲染），属于 React 允许的 ref 同步模式
                getWebViewRefRef.current = controls.getWebViewRef;

                return (
                  <AiSidebar
                    getWebViewRef={getWebViewRef}
                    sendExtraBody={sendExtraBody}
                    conversationSessions={conversationSessions}
                    selectedElement={selectedElement}
                    isElementSelectionSupported={
                      controls.isElementSelectionSupported
                    }
                    onClearElement={clearElement}
                    selectionMode={selectionMode}
                    onStartElementSelection={() => {
                      if (controls.enableElementSelection()) {
                        startElementSelection();
                      }
                    }}
                    onCancelElementSelection={() => {
                      controls.disableElementSelection();
                      cancelElementSelection();
                    }}
                    onManualScreenshot={handleManualScreenshot}
                  />
                );
              }}
              isAIPanelOpen={isPanelOpen}
              onAIPanelClose={closePanel}
              onElementSelected={captureElement}
              onElementSelectionCancel={cancelElementSelection}
            />
          </XProvider>
        </ConfigProvider>
      ),
      [EdgeElectronPageKey.Settings]: (
        <ElectronSettingsPage
          settings={settings}
          saving={settingsSaving}
          onBack={handleBackToBrowser}
          onSettingsChange={handleSettingsChange}
        />
      ),
    }[pageKey];
  }, [
    activeTab,
    activeTabId,
    cancelElementSelection,
    captureElement,
    clearElement,
    closePanel,
    getWebViewRef,
    handleBackToBrowser,
    handleCreateContentTab,
    handleManualScreenshot,
    handleSettingsChange,
    isPanelOpen,
    pageKey,
    selectedElement,
    selectionMode,
    sendExtraBody,
    settings,
    settingsSaving,
    startElementSelection,
    tabs,
    updateTab,
    conversationSessions,
    algorithm,
  ]);

  /** 初始化最大化状态 */
  useEffect(() => {
    void window.electron?.edge.isCurrentWindowMaximized().then(setIsMaximized);
  }, []);

  return (
    <ElectronEdgeWrapper id="edgeElectronApp">
      <ElectronTitleBar
        isMaximized={isMaximized}
        tabs={tabs}
        onSwitchTab={handleSwitchTab}
        onCloseTab={closeTab}
        onCreateTab={handleCreateTab}
        onPageKeyChange={handlePageKeyChange}
        onMaximizedChange={setIsMaximized}
        toolbarSlot={
          pageKey === EdgeElectronPageKey.Browser ? toolbarSlot : undefined
        }
      />
      {currentPage}
      <ElectronResizeHandles />
    </ElectronEdgeWrapper>
  );
};

/** Electron Edge 根容器 */
const ElectronEdgeWrapper = styled.div`
  --edge-menu-background: #1f1f1f;
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: var(--background-primary);
`;
