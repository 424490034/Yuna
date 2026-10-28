// info 壁纸面板头部测试：新建/切换会话的 loading 与失败错误可见性
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WallpaperPanelHeader } from '../adapters/WallpaperPanelHeader';

// info antd Select 桩：避免弹层/虚拟列表在 jsdom 留下未释放句柄
jest.mock('antd', () => {
  // info 取真实 React 构造受控 select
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
          onChange: (event: { target: { value: string } }) => {
            void props.onChange?.(event.target.value);
          },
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

// info 会话列表
const SESSIONS = [
  { id: 'session-1', title: '会话一' },
  { id: 'session-2', title: '会话二' },
];

describe('WallpaperPanelHeader', () => {
  it('新建会话失败时展示可见错误并恢复按钮', async () => {
    const onCreateSession = jest.fn(async () => {
      throw new Error('create failed');
    });

    render(
      <WallpaperPanelHeader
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
      <WallpaperPanelHeader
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

  it('项目栏标签可见，切换项目触发回调', async () => {
    // info 挂起的项目切换
    let resolveSwitch: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSwitch = resolve;
    });
    const onSelectProject = jest.fn(() => pending);

    render(
      <WallpaperPanelHeader
        isStreaming={false}
        sessions={SESSIONS}
        activeSessionId="session-1"
        projectBar={{ projectLabel: '壁纸库', onSelectProject }}
      />,
    );

    expect(screen.getByText('项目：壁纸库')).toBeInTheDocument();
    fireEvent.click(screen.getByText('切换项目'));

    expect(onSelectProject).toHaveBeenCalledTimes(1);
    expect(screen.getByText('切换中…')).toBeDisabled();

    resolveSwitch();
    await waitFor(() => expect(screen.getByText('切换项目')).not.toBeDisabled());
  });
});
