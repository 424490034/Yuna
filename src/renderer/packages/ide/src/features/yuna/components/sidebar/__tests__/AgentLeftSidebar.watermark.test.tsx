/** Agent 侧栏水位线：默认五条、展开收起、当前会话自动露出与仅归档空态。 */
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { defaultT } from '../../../../../../../agent-chat/src/i18n';
import type { ThreadInfo } from '../../../../../../../agent-chat/src/types/threadTypes';
import {
  AgentLeftSidebar,
  type AgentLeftSidebarProps,
  type AgentSidebarWorkspace,
} from '../../../../../../../agent-chat/src/components/sidebar/AgentLeftSidebar';

/** 可替换的归档上下文投影。 */
let mockArchiveUi: unknown = null;
jest.mock('../../../contexts/SessionArchiveUiContext', () => ({
  useSessionArchiveUi: () => mockArchiveUi,
}));

/** 构造线程。 */
function makeThreads(count: number): ThreadInfo[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `s${index + 1}`,
    title: `会话 ${index + 1}`,
    updatedAt: index,
    previewCount: 0,
    isToday: true,
  }));
}

/** 构造项目。 */
function makeWorkspace(threads: ThreadInfo[], overrides: Partial<AgentSidebarWorkspace> = {}): AgentSidebarWorkspace {
  return {
    path: '/ws/a',
    name: 'a',
    parent: '',
    isCurrent: true,
    isCollapsed: false,
    isWorkspaceFile: false,
    refs: [],
    threadCount: threads.length,
    todayThreads: threads,
    earlierThreads: [],
    ...overrides,
  };
}

/** 构造最小侧栏入参。 */
function makeProps(workspaces: AgentSidebarWorkspace[]): AgentLeftSidebarProps {
  const noop = () => undefined;
  return {
    t: defaultT,
    agentSidebarWorkspaces: workspaces,
    renderThreadItem: (thread) => <span key={thread.id} data-testid="agent-session-row">{thread.title}</span>,
    editingWorkspacePath: null,
    editingWorkspaceNameDraft: '',
    workspaceNameInputRef: createRef<HTMLInputElement>(),
    onWorkspaceNameDraftChange: noop,
    commitWorkspaceAliasEdit: noop,
    cancelWorkspaceAliasEdit: noop,
    handleWorkspacePrimaryAction: jest.fn(),
    onWorkspaceDisclosureToggle: jest.fn(),
    workspaceMenuPath: null,
    closeWorkspaceMenu: noop,
    openWorkspaceMenu: noop,
    onNewThread: noop,
    onNewThreadForWorkspace: noop,
    onBindReferenceForWorkspace: noop,
    onRemoveReferenceForWorkspace: noop,
    referenceActionBusy: false,
    onRefreshWorkspaces: noop,
    openWorkspacePicker: noop,
    openQuickOpen: noop,
    openPluginSettings: noop,
    openGeneralSettings: noop,
    openDshOnboarding: noop,
  };
}

describe('AgentLeftSidebar 水位线', () => {
  beforeEach(() => {
    mockArchiveUi = {
      archiveFilter: 'default',
      setArchiveFilter: jest.fn(),
      currentId: null,
      attentionIds: new Set(),
      searchActive: false,
    };
  });

  it('默认 5 条，展开其余 3 条后显示全部并可收起', () => {
    render(<AgentLeftSidebar {...makeProps([makeWorkspace(makeThreads(8))])} />);
    expect(screen.getAllByTestId('agent-session-row')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: '展开其余 3 个会话' }));
    expect(screen.getAllByTestId('agent-session-row')).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: '收起' }));
    expect(screen.getAllByTestId('agent-session-row')).toHaveLength(5);
  });

  it('当前会话在阈值之后时自动露出到该行', () => {
    mockArchiveUi = {
      archiveFilter: 'default',
      setArchiveFilter: jest.fn(),
      currentId: 's8',
      attentionIds: new Set(),
      searchActive: false,
    };
    render(<AgentLeftSidebar {...makeProps([makeWorkspace(makeThreads(8))])} />);
    expect(screen.getAllByTestId('agent-session-row')).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /展开其余/ })).not.toBeInTheDocument();
  });

  it('仅归档且无项目结果时显示归档空态并允许回退筛选', () => {
    const setArchiveFilter = jest.fn();
    mockArchiveUi = {
      archiveFilter: 'only',
      setArchiveFilter,
      currentId: null,
      attentionIds: new Set(),
      searchActive: false,
    };
    render(<AgentLeftSidebar {...makeProps([])} />);
    expect(screen.getByText('暂无已归档会话')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看其他会话' }));
    expect(setArchiveFilter).toHaveBeenCalledWith('default');
  });
});
