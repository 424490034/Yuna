// info AgentAgentCenterColumn 可选开关测试：右栏按钮组与工作区启动器默认渲染、可按开关隐藏
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import {
  AgentAgentCenterColumn,
  type AgentAgentCenterColumnProps,
} from '../../../../../../../agent-chat/src/components/shell/AgentAgentCenterColumn';

// info 对话面板较重且与本组件开关无关，替换为空节点
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatPanel', () => ({
  AgentChatPanel: () => <div data-testid="chat-panel" />,
}));
// info 工作区启动器带下拉与存储副作用，仅保留可断言的占位节点
jest.mock('../../../../../../../agent-chat/src/components/shell/AgentWorkspaceLauncher', () => ({
  AgentWorkspaceLauncher: () => <div data-testid="workspace-launcher" />,
}));
// info ACP 徽标内部订阅 store，与本组件开关无关
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpBadge', () => ({ AgentChatAcpBadge: () => null }));
// info DEV 探针依赖 import.meta，Jest CJS 下替换为直通
jest.mock('../../../../../../../agent-chat/src/components/common/devProfiler', () => ({
  DevProfiler: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));
// info DEV 标记同样依赖 import.meta，测试中固定为非 DEV
jest.mock('../../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));

// info 固定翻译函数：直接回显 key
const t = (key: string): string => key;

// info 构造组件必填 props
function createProps(): AgentAgentCenterColumnProps {
  return {
    t,
    hasConversation: true,
    workspace: 'D:/work/demo',
    workspaceBasename: 'demo',
    currentThreadTitle: '当前会话',
    onPlanNewIdea: jest.fn(),
    hasAgentPlanSidebarContent: true,
    agentRightSidebarOpen: false,
    agentRightSidebarView: 'git',
    toggleAgentRightSidebarView: jest.fn(),
    onOpenWorkspaceFolder: jest.fn(),
    onOpenBrowserWindow: jest.fn(),
    onLaunchWorkspaceWithTool: jest.fn(),
    chatPanelProps: {} as AgentAgentCenterColumnProps['chatPanelProps'],
  };
}

describe('AgentAgentCenterColumn 可选开关', () => {
  it('默认渲染右栏按钮组与工作区启动器', () => {
    render(<AgentAgentCenterColumn {...createProps()} />);

    expect(screen.getByLabelText('app.rightSidebarViews')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-launcher')).toBeInTheDocument();
  });

  it('showRailToggleGroup=false 时整组右栏按钮隐藏', () => {
    render(<AgentAgentCenterColumn {...createProps()} showRailToggleGroup={false} />);

    expect(screen.queryByLabelText('app.rightSidebarViews')).not.toBeInTheDocument();
    expect(screen.queryByTestId('workspace-launcher')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('app.tabPlan')).not.toBeInTheDocument();
  });

  it('showWorkspaceLauncher=false 时仅隐藏工作区启动器，其余右栏按钮保留', () => {
    render(<AgentAgentCenterColumn {...createProps()} showWorkspaceLauncher={false} />);

    expect(screen.getByLabelText('app.rightSidebarViews')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-launcher')).not.toBeInTheDocument();
    expect(screen.getByLabelText('agent.session.title')).toBeInTheDocument();
    expect(screen.getByLabelText('app.tabGit')).toBeInTheDocument();
  });

  it('开关从默认切换为关闭时重新渲染并隐藏按钮组', () => {
    const props = createProps();
    const { rerender } = render(<AgentAgentCenterColumn {...props} />);

    expect(screen.getByLabelText('app.rightSidebarViews')).toBeInTheDocument();

    rerender(<AgentAgentCenterColumn {...props} showRailToggleGroup={false} />);

    expect(screen.queryByLabelText('app.rightSidebarViews')).not.toBeInTheDocument();
  });
});
