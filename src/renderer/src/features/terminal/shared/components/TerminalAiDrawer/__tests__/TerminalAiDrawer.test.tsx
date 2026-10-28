// info 抽屉壳测试：只透传终端上下文，会话数据由 TerminalPanel 内的 yuna 链路自管理
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { TerminalAiDrawer } from '..';
import { UserThemeProvider, useUserThemeContext } from '../../../../../../providers/userThemeConfig';

// info 面板桩：记录透传的终端上下文
jest.mock('../adapters/TerminalPanel', () => {
  // info 取真实 React 以便渲染节点
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    TerminalPanel: (props: {
      visible: boolean;
      mode?: string;
      terminalTitle?: string;
      workspacePath?: string;
      terminalSessionKey?: string;
      getTerminalSnapshot?: () => string | undefined;
    }) =>
      ReactActual.createElement(
        'div',
        {
          'data-testid': 'terminal-panel',
          'data-visible': String(props.visible),
          'data-mode': props.mode ?? '',
          'data-title': props.terminalTitle ?? '',
          'data-workspace': props.workspacePath ?? '',
          'data-session-key': props.terminalSessionKey ?? '',
          'data-snapshot': props.getTerminalSnapshot?.() ?? '',
        },
        ReactActual.createElement('span', null, 'panel'),
      ),
  };
});

// info 壳桩：透传宽度 key 与可见性
jest.mock('../../../../../../components/ai/shared/ResizableAiDrawer', () => {
  // info 取真实 React 以便渲染节点
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    ResizableAiDrawer: (props: {
      storageKey: string;
      visible: boolean;
      featureLabel: string;
      theme?: string;
      children?: import('react').ReactNode;
    }) =>
      ReactActual.createElement(
        'div',
        {
          'data-testid': 'drawer-shell',
          'data-storage-key': props.storageKey,
          'data-visible': String(props.visible),
          'data-feature-label': props.featureLabel,
          'data-theme': props.theme ?? '',
        },
        props.children,
      ),
  };
});

// info 主题切换宿主：抽屉壳主题来自主应用主题上下文
const ThemeHarness: React.FC = () => {
  // info 主应用主题切换入口
  const { updateTheme } = useUserThemeContext();
  return (
    <>
      <button type="button" onClick={updateTheme}>
        toggle-theme
      </button>
      <TerminalAiDrawer visible />
    </>
  );
};

describe('TerminalAiDrawer', () => {
  it('仅透传终端上下文，不再接收旧内核 chat/session props', () => {
    render(
      <TerminalAiDrawer
        visible
        mode="claude"
        terminalTitle="命令提示符"
        workspacePath="D:/work/demo"
        terminalSessionKey="terminal-1"
        getTerminalSnapshot={() => 'snapshot-text'}
        onClose={() => undefined}
      />,
    );

    // info 壳参数保持不变
    const shell = screen.getByTestId('drawer-shell');
    expect(shell).toHaveAttribute('data-storage-key', 'terminal-ai-drawer-width');
    expect(shell).toHaveAttribute('data-visible', 'true');
    expect(shell).toHaveAttribute('data-feature-label', 'TerminalAiDrawer');

    // info 终端上下文完整透传到面板
    const panel = screen.getByTestId('terminal-panel');
    expect(panel).toHaveAttribute('data-visible', 'true');
    expect(panel).toHaveAttribute('data-mode', 'claude');
    expect(panel).toHaveAttribute('data-title', '命令提示符');
    expect(panel).toHaveAttribute('data-workspace', 'D:/work/demo');
    expect(panel).toHaveAttribute('data-session-key', 'terminal-1');
    expect(panel).toHaveAttribute('data-snapshot', 'snapshot-text');
  });

  it('壳主题跟随主应用主题切换', () => {
    render(
      <UserThemeProvider>
        <ThemeHarness />
      </UserThemeProvider>,
    );

    // info 默认浅色主题透传到抽屉壳
    expect(screen.getByTestId('drawer-shell')).toHaveAttribute('data-theme', 'white');

    fireEvent.click(screen.getByText('toggle-theme'));

    // info 切换后抽屉壳同步为深色主题
    expect(screen.getByTestId('drawer-shell')).toHaveAttribute('data-theme', 'dark');
  });
});
