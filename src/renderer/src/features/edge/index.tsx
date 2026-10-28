import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import styled from 'styled-components';
import { ConfigProvider, theme as antdTheme } from 'antd';
import { XProvider } from '@ant-design/x';
import { useUserThemeContext } from '../../providers/userThemeConfig';
import { Theme } from '../../consts/theme';
import {
  EDGE_ELECTRON_DEFAULT_SETTINGS,
  EdgeElectronSettingsDTO,
} from '../../../../main/utils/nodeServer/types/edge/settings';
import {
  useEdgeElectronSettingsQuery,
  useEdgeElectronSettingsUpdate,
} from '../../apis/edge/settings';
import { ElectronSettingsPage } from '../edgeElectron/components/ElectronSettingsPage';
import { EdgeElectronPageKey } from '../edgeElectron/types';
import { Content, WindowChrome } from './layout';
import { useTabManager } from './hooks/useTabManager';
import { AiSidebar } from './components/AiSidebar';
import { AiToggleButton } from './components/AiSidebar/components/AiToggleButton';
import { useEdgeAiPanel } from './components/AiSidebar/hooks/useEdgeAiPanel';
import { useTabContext } from './components/AiSidebar/hooks/useTabContext';
import type { EdgeWebViewRef } from './components/EdgeWebView';

/**
 * Edge 浏览器页面组件
 */
export const EdgePage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.edge);

  // info 主题切换
  const { theme: userTheme } = useUserThemeContext();
  const algorithm = userTheme === Theme.Dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm;

  /** 当前页面键 */
  const [pageKey, setPageKey] = useState<EdgeElectronPageKey>(
    EdgeElectronPageKey.Browser,
  );

  /** Edge 设置 */
  const [settings, setSettings] = useState<EdgeElectronSettingsDTO>(
    EDGE_ELECTRON_DEFAULT_SETTINGS,
  );

  /** 设置是否加载完成 */
  const [settingsReady, setSettingsReady] = useState(false);

  /** 查询Edge设置 */
  const [, querySettings] = useEdgeElectronSettingsQuery();

  /** 查询Edge设置引用 */
  const querySettingsRef = React.useRef(querySettings);

  /** 更新Edge设置 */
  const [{ loading: settingsSaving }, updateSettings] =
    useEdgeElectronSettingsUpdate();

  querySettingsRef.current = querySettings;

  const {
    tabs,
    activeTabId,
    activeTab,
    createTab,
    closeTab,
    switchTab,
    updateTab,
  } = useTabManager();

  const containerId = wnapp.icon + 'App';
  const createTabRef = React.useRef(createTab);

  createTabRef.current = createTab;

  // info AI 面板状态
  const { tabInfo } = useTabContext({ activeTab });

  // info 获取 webview ref 的方法（通过 Content 组件 controls 暴露）
  // info 初始返回 null，由 Content 内部覆盖实际实现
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

  /**
   * 创建新标签页（设置页中点击「+」时同步切回浏览器页，与 edgeElectron 行为一致）
   */
  const handleCreateTab = useCallback(() => {
    createTab({ url: settings.homeUrl });
    setPageKey(EdgeElectronPageKey.Browser);
  }, [createTab, settings.homeUrl]);

  /**
   * 打开 Edge 设置页
   */
  const handleOpenSettings = useCallback(() => {
    setPageKey(EdgeElectronPageKey.Settings);
  }, []);

  /**
   * 返回浏览器页
   */
  const handleBackToBrowser = useCallback(() => {
    setPageKey(EdgeElectronPageKey.Browser);
  }, []);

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

  /**
   * 修改Edge设置
   */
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

  /**
   * 初始化Edge设置
   */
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
  // info （防孤儿视图白屏盖住页面；SPA 路由离开时本 effect cleanup 移除监听，不影响其他页面）
  useEffect(() => {
    const handleBeforeUnload = () => {
      window.electron?.ipcRenderer.sendMessage('edge:page-unload');
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  /**
   * 初始化默认标签页
   */
  const defaultTabInitializedRef = React.useRef(false);

  useEffect(() => {
    if (!settingsReady) return;

    // 有标签页时更新初始化标记
    if (tabs.length > 0) {
      defaultTabInitializedRef.current = true;
      return;
    }

    // 窗口已隐藏时重置初始化标记，以便重新打开时重新创建默认标签页
    if (wnapp.hide) {
      defaultTabInitializedRef.current = false;
      return;
    }

    // 窗口可见且没有标签页时，创建默认标签页
    if (!defaultTabInitializedRef.current) {
      defaultTabInitializedRef.current = true;
      createTabRef.current({ url: settings.homeUrl });
    }
  }, [settings.homeUrl, settingsReady, tabs.length, wnapp.hide]);

  // info AI 工具栏按钮
  const toolbarSlot = useMemo(() => {
    return (
      <AiToggleButton
        active={isPanelOpen}
        onClick={isPanelOpen ? closePanel : openPanel}
      />
    );
  }, [isPanelOpen, openPanel, closePanel]);

  /**
   * 当前页面组件
   */
  const currentPage = useMemo(() => {
    return {
      [EdgeElectronPageKey.Browser]: (
        <Content
          tabs={tabs}
          activeTabId={activeTabId}
          activeTab={activeTab}
          updateTab={updateTab}
          createTab={createTab}
          homeUrl={settings.homeUrl}
          omniboxSettings={settings}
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
                onClose={closePanel}
                title={
                  activeTab?.title
                    ? `Edge AI - ${activeTab.title}`
                    : 'Edge AI 助手'
                }
              />
            );
          }}
          isAIPanelOpen={isPanelOpen}
          onAIPanelClose={closePanel}
          onElementSelected={captureElement}
          onElementSelectionCancel={cancelElementSelection}
        />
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
    createTab,
    getWebViewRef,
    handleBackToBrowser,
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
  ]);

  return (
    <Wrapper
      className="msfiles floatTab dpShad relative"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        borderRadius: wnapp.size === 'full' ? 0 : 12,
        zIndex: wnapp.z,
      }}
      data-hide={wnapp.hide}
      id={containerId}
    >
      <ConfigProvider
        theme={{ algorithm }}
        // getPopupContainer={(node) => {
        //   if (node) return node.parentNode as HTMLElement;
        //   return document.body;
        // }}
      >
        <XProvider theme={{ algorithm }}>
          {!wnapp.hide ? (
            <>
              <WindowChrome
                app={wnapp.action}
                icon={wnapp.icon}
                size={wnapp.size}
                name="浏览器"
                invert
                tabs={tabs}
                onSwitchTab={handleSwitchTab}
                onCloseTab={closeTab}
                onCreateTab={handleCreateTab}
                onOpenSettings={handleOpenSettings}
                toolbarSlot={
                  pageKey === EdgeElectronPageKey.Browser
                    ? toolbarSlot
                    : undefined
                }
              />
              <BodyWrapper>{currentPage}</BodyWrapper>
            </>
          ) : null}
        </XProvider>
      </ConfigProvider>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  --edge-menu-background: #1f1f1f;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

const BodyWrapper = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;
