import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TerminalPanelHeader } from '../adapters/TerminalPanelHeader';

// antd Select 桩：避免弹层/虚拟列表在 jsdom 留下未释放句柄
jest.mock('antd', () => {
  // 取真实 React 构造受控 select
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    Select: (props: {
      value?: string;
      options?: ReadonlyArray<{ label: string; value: string }>;
      loading?: boolean;
      disabled?: boolean;
      onChange?: (value: string) => void | Promise<void>;
      'aria-label'?: string;
    }) =>
      ReactActual.createElement(
        'select',
        {
          'data-testid': 'session-select',
          'data-loading': String(props.loading === true),
          'aria-label': props['aria-label'],
          value: props.value ?? '',
          disabled: props.disabled,
          onChange: (event: { target: { value: string } }) =>
            void props.onChange?.(event.target.value),
        },
        (props.options ?? []).map((option) =>
          ReactActual.createElement(
            'option',
            { key: option.value, value: option.value },
            option.label,
          ),
        ),
      ),
  };
});

// 会话列表
const SESSIONS = [
  { id: 'session-1', title: '会话一' },
  { id: 'session-2', title: '会话二' },
];

describe('TerminalPanelHeader', () => {
  it('新建会话在后端调用期间 loading 且禁用', async () => {
    let resolveCreate: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveCreate = resolve;
    });
    const onCreateSession = jest.fn(() => pending);

    render(
      <TerminalPanelHeader
        isStreaming={false}
        sessions={SESSIONS}
        activeSessionId="session-1"
        onCreateSession={onCreateSession}
      />,
    );

    fireEvent.click(screen.getByText('新建会话'));
    expect(onCreateSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText('创建中…')).toBeDisabled();

    resolveCreate();
    await waitFor(() => expect(screen.getByText('新建会话')).toBeInTheDocument());
  });

  it('新建会话失败时展示可见错误并恢复按钮', async () => {
    const onCreateSession = jest.fn(async () => {
      throw new Error('create failed');
    });

    render(
      <TerminalPanelHeader
        isStreaming={false}
        sessions={SESSIONS}
        activeSessionId="session-1"
        onCreateSession={onCreateSession}
      />,
    );

    fireEvent.click(screen.getByText('新建会话'));

    expect(await screen.findByRole('alert')).toHaveTextContent('新建会话失败，请重试');
    expect(screen.getByText('新建会话')).not.toBeDisabled();
  });

  it('切换会话失败时展示可见错误并恢复选择器', async () => {
    const onSelectSession = jest.fn(async () => {
      throw new Error('select failed');
    });

    render(
      <TerminalPanelHeader
        isStreaming={false}
        sessions={SESSIONS}
        activeSessionId="session-1"
        onSelectSession={onSelectSession}
      />,
    );

    fireEvent.change(screen.getByTestId('session-select'), {
      target: { value: 'session-2' },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('切换会话失败，请重试');
    expect(screen.getByTestId('session-select')).not.toBeDisabled();
  });

  it('切换会话在 Promise 未完成期间 loading，完成后恢复', async () => {
    let resolveSelect: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSelect = resolve;
    });
    const onSelectSession = jest.fn(() => pending);

    render(
      <TerminalPanelHeader
        isStreaming={false}
        sessions={SESSIONS}
        activeSessionId="session-1"
        onSelectSession={onSelectSession}
      />,
    );

    fireEvent.change(screen.getByTestId('session-select'), {
      target: { value: 'session-2' },
    });

    expect(onSelectSession).toHaveBeenCalledWith('session-2');
    expect(screen.getByTestId('session-select')).toHaveAttribute('data-loading', 'true');

    resolveSelect();
    await waitFor(() =>
      expect(screen.getByTestId('session-select')).toHaveAttribute('data-loading', 'false'),
    );
  });

  it('项目栏展示标签并在切换期间禁用、完成后恢复', async () => {
    // info 挂起的项目切换
    let resolveSwitch: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSwitch = resolve;
    });
    const onSelectProject = jest.fn(() => pending);

    render(
      <TerminalPanelHeader
        isStreaming={false}
        sessions={SESSIONS}
        activeSessionId="session-1"
        projectBar={{ projectLabel: 'demo', onSelectProject }}
      />,
    );

    expect(screen.getByText('项目：demo')).toBeInTheDocument();
    fireEvent.click(screen.getByText('切换项目'));

    expect(onSelectProject).toHaveBeenCalledTimes(1);
    expect(screen.getByText('切换中…')).toBeDisabled();

    resolveSwitch();
    await waitFor(() => expect(screen.getByText('切换项目')).not.toBeDisabled());
  });

  it('项目切换失败时展示可见错误', async () => {
    const onSelectProject = jest.fn(async () => {
      throw new Error('pick failed');
    });

    render(
      <TerminalPanelHeader
        isStreaming={false}
        sessions={SESSIONS}
        activeSessionId="session-1"
        projectBar={{ projectLabel: 'demo', onSelectProject }}
      />,
    );

    fireEvent.click(screen.getByText('切换项目'));

    expect(await screen.findByRole('alert')).toHaveTextContent('切换项目失败，请重试');
    expect(screen.getByText('切换项目')).not.toBeDisabled();
  });

  it('保留关闭入口并展示生成中状态', () => {
    const onClose = jest.fn();
    render(
      <TerminalPanelHeader
        terminalTitle="命令提示符"
        isStreaming
        sessions={SESSIONS}
        activeSessionId="session-1"
        onClose={onClose}
      />,
    );

    expect(screen.getByText('命令提示符 AI 助手')).toBeInTheDocument();
    expect(screen.getByText('生成中…')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('关闭 AI 助手'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
