// info Edge 面板头部测试：项目栏标签、切换触发与现有标签上下文共存
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EdgeHeader } from '../adapters/EdgeHeader';

// info antd Select 桩：避免弹层/虚拟列表在 jsdom 留下未释放句柄
jest.mock('antd', () => {
  // info 取真实 React 构造受控 select
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    Select: (props: {
      value?: string;
      options?: ReadonlyArray<{ label: string; value: string }>;
      onChange?: (value: string) => void | Promise<void>;
      'aria-label'?: string;
    }) =>
      ReactActual.createElement(
        'select',
        {
          'data-testid': 'session-select',
          'aria-label': props['aria-label'],
          value: props.value ?? '',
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

// info 标签页上下文
const TAB_INFO = {
  id: 'tab-1',
  title: '示例页面',
  url: 'https://example.com/docs',
};

// info 会话列表
const SESSIONS = [{ id: 'session-1', title: '会话一' }];

describe('EdgeHeader', () => {
  it('项目栏展示标签并在切换期间禁用、完成后恢复', async () => {
    // info 挂起的项目切换
    let resolveSwitch: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSwitch = resolve;
    });
    const onSelectProject = jest.fn(() => pending);

    render(
      <EdgeHeader
        tabInfo={TAB_INFO}
        isStreaming={false}
        sessions={SESSIONS}
        activeSessionId="session-1"
        projectBar={{ projectLabel: 'site', onSelectProject }}
      />,
    );

    // info 原有标签上下文与项目标签同时可见
    expect(screen.getByText('示例页面')).toBeInTheDocument();
    expect(screen.getByText('example.com')).toBeInTheDocument();
    expect(screen.getByText('项目：site')).toBeInTheDocument();

    fireEvent.click(screen.getByText('切换项目'));

    expect(onSelectProject).toHaveBeenCalledTimes(1);
    expect(screen.getByText('切换中…')).toBeDisabled();

    resolveSwitch();
    await waitFor(() => expect(screen.getByText('切换项目')).not.toBeDisabled());
  });
});
