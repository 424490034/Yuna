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
import type { EdgeWebViewRef } from '../edge/components/EdgeWebView';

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
    chat,
    conversationSessions,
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

  /** 监听主进程发来的 edge:create-tab IPC（AI agent 通过 open_tab 工具创建标签页时触发） */
  useEffect(() => {
    const cleanup = window.electron?.ipcRenderer.on<{
      tabId: string;
      url: string;
      background: boolean;
    }>('edge:create-tab', (data) => {
      createTabRef.current({
        url: data.url,
        background: data.background,
        tabId: data.tabId,
      });
    });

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
              omniboxSettings={settings}
              aiPanel={(controls) => {
                // info F8 同步 webview ref 给 useEdgeAiPanel
                // info 注：controls.getWebViewRef 是 useMemo 稳定引用（来自 Content 的 elementSelectionControls）
                // info 此处仅做 ref.current 赋值（不触发重渲染），属于 React 允许的 ref 同步模式
                getWebViewRefRef.current = controls.getWebViewRef;

                return (
                  <AiSidebar
                    chat={chat}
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
    chat,
    clearElement,
    closePanel,
    handleBackToBrowser,
    handleCreateContentTab,
    handleManualScreenshot,
    handleSettingsChange,
    isPanelOpen,
    pageKey,
    selectedElement,
    selectionMode,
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
        onSwitchTab={switchTab}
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
