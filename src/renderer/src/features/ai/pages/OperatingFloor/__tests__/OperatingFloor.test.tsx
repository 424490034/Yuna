// info OperatingFloor 页面集成测试：Provider 顺序、两列组装、空态快捷指令与联网开关
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// info 面板入口桩：作用域、布局组件与工作区管理器
jest.mock('../../../../../../packages/ide/src/features/yuna/panelEntry', () =>
  jest
    .requireActual<{ createPanelEntryMock: () => Record<string, unknown> }>(
      './helpers/operatingFloorPanelEntryMock',
    )
    .createPanelEntryMock(),
);

// info 公共面板 hook 桩：只保留中心列消费的字段
jest.mock('../../../yunaPanel/useYunaPanelProps', () => ({
  useYunaPanelProps: jest.fn(),
}));
jest.mock('../../../yunaPanel/useYunaShellProviders', () => ({
  useYunaShellProviders: jest.fn(() => ({})),
}));
jest.mock('../../../yunaPanel/modelBridge', () => ({
  useYunaModelVision: jest.fn(() => false),
  sendWithSelectedModel: jest.fn(
    (send: (text: string, modelId?: string) => void | Promise<void>, text: string) =>
      send(text),
  ),
}));

// info 页面数据 hook 桩
jest.mock('../hooks/useOperatingFloorChat', () => ({
  useOperatingFloorChat: jest.fn(),
}));
jest.mock('../hooks/useOperatingFloorThreadActions', () => ({
  useOperatingFloorThreadActions: jest.fn(),
}));
jest.mock('../hooks/useOperatingFloorSidebar', () => ({
  useOperatingFloorSidebar: jest.fn(),
}));
jest.mock('../hooks/useOperatingFloorKnowledgeBases', () => ({
  useOperatingFloorKnowledgeBases: jest.fn(),
}));

import type { YunaPanelProps } from '../../../yunaPanel/types';
import { useYunaPanelProps } from '../../../yunaPanel/useYunaPanelProps';
import { useOperatingFloorChat } from '../hooks/useOperatingFloorChat';
import { useOperatingFloorThreadActions } from '../hooks/useOperatingFloorThreadActions';
import { useOperatingFloorSidebar } from '../hooks/useOperatingFloorSidebar';
import { useOperatingFloorKnowledgeBases } from '../hooks/useOperatingFloorKnowledgeBases';
import { OperatingFloor } from '..';

// info 中心列发送桩
const mockSend = jest.fn();

// info 线程摘要桩
const currentThread = { id: 't1', title: '今日会话', updatedAt: 1, previewCount: 1, hasUserMessages: true, isToday: true };

// info 线程 API 桩
const mockThreads = {
  threads: [currentThread],
  currentId: 't1',
  sidebarThreadsByPathKey: {},
  getCachedThreadsForWorkspace: () => null,
  resetThreadState: jest.fn(),
  refreshThreads: jest.fn(async () => 't1'),
  refreshAgentSidebarThreads: jest.fn(async () => undefined),
};

// info 构造原生运行态
function createNative(messages: Array<{ role: 'user' | 'assistant'; content: string }>) {
  return {
    persistedMessages: messages,
    messagesThreadId: 't1',
    currentId: 't1',
    awaitingReply: false,
    lastTurnUsage: null,
    thoughtSecondsByThread: {},
    streamStartedAtRef: { current: null },
    firstTokenAtRef: { current: null },
    toolApprovalRequest: null,
    respondToolApproval: jest.fn(),
    composerMode: 'agent',
  };
}

// info 构造聊天数据层返回值
function createChatResult(messages: Array<{ role: 'user' | 'assistant'; content: string }> = []) {
  return {
    shell: undefined,
    threadsApi: {
      threads: mockThreads,
      loading: false,
      createThread: jest.fn(),
      ensureThread: jest.fn(),
      selectThread: jest.fn(),
      currentThreadModelId: '',
      setCurrentThreadModelId: jest.fn(),
    },
    source: {
      messages: [],
      isStreaming: false,
      sendMessage: mockSend,
      stopGeneration: jest.fn(),
      activeSessionId: 't1',
    },
    native: createNative(messages),
  };
}

// info 知识库选择桩
const mockKnowledgeBases = {
  bases: [],
  selectedIds: [12],
  selectedNames: [],
  toggle: jest.fn(),
  add: jest.fn(),
  remove: jest.fn(),
  refresh: jest.fn(async () => undefined),
  loading: false,
  error: false,
};

// info 侧栏装配桩
const mockNewThread = jest.fn();
const mockWorkspaceActions = {
  workspaceMenu: { path: null, top: 0, left: 0 },
  closeWorkspaceMenu: jest.fn(),
  beginWorkspaceAliasEdit: jest.fn(),
  revealWorkspaceInOs: jest.fn(async () => undefined),
  removeWorkspaceFromSidebar: jest.fn(async () => undefined),
};

// info 面板 props 桩
function createPanelProps(): YunaPanelProps {
  return {
    sharedComposerProps: { plusMenuOpen: false },
    composerOverlays: { enabled: true, disabledModes: ['plan', 'team'] },
  } as unknown as YunaPanelProps;
}

beforeEach(() => {
  mockSend.mockReset();
  mockNewThread.mockReset();
  jest.mocked(useOperatingFloorChat).mockReturnValue(createChatResult() as never);
  jest.mocked(useOperatingFloorThreadActions).mockReturnValue({} as never);
  jest.mocked(useOperatingFloorKnowledgeBases).mockReturnValue(mockKnowledgeBases as never);
  jest.mocked(useYunaPanelProps).mockReturnValue(createPanelProps());
  jest.mocked(useOperatingFloorSidebar).mockReturnValue({
    sidebarProps: {
      t: (key: string) => key,
      agentSidebarWorkspaces: [],
      renderThreadItem: () => null,
      onNewThread: mockNewThread,
    } as never,
    threadItemProps: {} as never,
    workspaceActions: mockWorkspaceActions as never,
  });
});

describe('OperatingFloor', () => {
  it('Provider 顺序为 YunaScope → I18n → AppShellProviders，并呈现两列布局', () => {
    const { container } = render(<OperatingFloor />);

    const scope = container.querySelector('.yuna-scope');
    const i18n = screen.getByTestId('yuna-i18n-provider');
    const providers = screen.getByTestId('app-shell-providers');

    expect(scope).not.toBeNull();
    expect(scope).toContainElement(i18n);
    expect(i18n).toContainElement(providers);
    expect(providers).toContainElement(screen.getByTestId('left-sidebar'));
    expect(providers).toContainElement(screen.getByTestId('center-column'));
  });

  it('中心列关闭右栏与工作区启动器，并展示当前线程标题', () => {
    render(<OperatingFloor />);

    const center = screen.getByTestId('center-column');
    expect(center).toHaveAttribute('data-show-rail', 'false');
    expect(center).toHaveAttribute('data-show-launcher', 'false');
    expect(screen.getByTestId('center-title')).toHaveTextContent('今日会话');
  });

  it('无消息时展示快捷指令，点击直达发送', () => {
    render(<OperatingFloor />);

    expect(screen.getByTestId('center-above')).toHaveTextContent('above');
    fireEvent.click(screen.getByText('总结当前项目'));
    expect(mockSend).toHaveBeenCalledWith('请总结当前项目的目标、技术栈与主要模块。');
  });

  it('已有消息时不再展示快捷指令', () => {
    jest
      .mocked(useOperatingFloorChat)
      .mockReturnValue(createChatResult([{ role: 'user', content: '历史问题' }]) as never);

    render(<OperatingFloor />);

    expect(screen.getByTestId('center-above')).toHaveTextContent('empty');
  });

  it('知识库选择传入聊天层，联网开关按轮写入并下发', () => {
    render(<OperatingFloor />);

    expect(useOperatingFloorChat).toHaveBeenLastCalledWith(
      expect.objectContaining({ selectedKnowledgeBaseIds: [12], webSearch: false }),
    );

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /联网/ }));
    });

    expect(useOperatingFloorChat).toHaveBeenLastCalledWith(
      expect.objectContaining({ webSearch: true }),
    );
  });

  it('左侧栏新建入口直达线程动作', () => {
    render(<OperatingFloor />);

    fireEvent.click(screen.getByText('新建线程'));
    expect(mockNewThread).toHaveBeenCalled();
  });
});
