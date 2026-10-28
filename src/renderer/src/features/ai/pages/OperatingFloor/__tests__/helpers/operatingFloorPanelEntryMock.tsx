// info OperatingFloor 测试桩：面板入口与工作区管理器最小契约
import React from 'react';

// info 中心列桩属性
interface CenterColumnStubProps {
  // info 当前线程标题
  currentThreadTitle: string;
  // info 是否渲染右栏切换
  showRailToggleGroup?: boolean;
  // info 是否渲染工作区启动器
  showWorkspaceLauncher?: boolean;
  // info 对话面板插槽
  chatPanelProps: { aboveMessages?: React.ReactNode; senderPrefix?: React.ReactNode };
}

// info 面板入口桩工厂
export function createPanelEntryMock(): Record<string, unknown> {
  return {
    installPlatformYunaShell: () => undefined,
    I18nProvider: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="yuna-i18n-provider">{children}</div>
    ),
    AppShellProviders: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="app-shell-providers">{children}</div>
    ),
    AgentLeftSidebar: ({ onNewThread }: { onNewThread: () => void }) => (
      <div data-testid="left-sidebar">
        <button type="button" onClick={() => onNewThread()}>
          新建线程
        </button>
      </div>
    ),
    AgentAgentCenterColumn: (props: CenterColumnStubProps) => (
      <div
        data-testid="center-column"
        data-show-rail={String(props.showRailToggleGroup)}
        data-show-launcher={String(props.showWorkspaceLauncher)}
      >
        <span data-testid="center-title">{props.currentThreadTitle}</span>
        <span data-testid="center-above">
          {props.chatPanelProps.aboveMessages ? 'above' : 'empty'}
        </span>
        <div data-testid="above-slot">{props.chatPanelProps.aboveMessages}</div>
        <div data-testid="sender-prefix">{props.chatPanelProps.senderPrefix}</div>
      </div>
    ),
    AgentSidebarThreadItem: () => null,
    useI18n: () => ({
      t: (key: string) => key,
      locale: 'zh-CN',
      setLocale: () => undefined,
    }),
    useWorkspaceManager: () => ({
      workspace: 'D:/Current',
      setWorkspace: jest.fn(),
      folderRecents: ['D:/Current'],
      homeRecents: [],
      workspaceAliases: {},
      setWorkspaceAliases: jest.fn(),
      hiddenAgentWorkspacePaths: [],
      setHiddenAgentWorkspacePaths: jest.fn(),
      collapsedAgentWorkspacePaths: [],
      setCollapsedAgentWorkspacePaths: jest.fn(),
      setFolderRecents: jest.fn(),
      setHomeRecents: jest.fn(),
      folders: [],
      refsByPath: {},
      refreshFolders: jest.fn(async () => []),
      refreshWorkspaceRecents: jest.fn(async () => undefined),
      addReferenceFolder: jest.fn(async () => ({ ok: true })),
      removeReferenceFolder: jest.fn(async () => ({ ok: true })),
      referenceActionBusy: false,
    }),
  };
}
