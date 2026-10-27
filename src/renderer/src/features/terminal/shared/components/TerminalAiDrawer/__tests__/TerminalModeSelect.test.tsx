import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TerminalModeSelect } from '../adapters/TerminalModeSelect';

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
          'data-testid': 'mode-select',
          'data-loading': String(props.loading === true),
          'aria-label': props['aria-label'],
          value: props.value,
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

describe('TerminalModeSelect', () => {
  it('切换模式触发回调，并在 Promise 未完成期间保持 loading', async () => {
    let resolveChange: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveChange = resolve;
    });
    const onChange = jest.fn(() => pending);

    render(<TerminalModeSelect mode="resident" onChange={onChange} />);
    fireEvent.change(screen.getByTestId('mode-select'), { target: { value: 'claude' } });

    expect(onChange).toHaveBeenCalledWith('claude');
    expect(screen.getByTestId('mode-select')).toHaveAttribute('data-loading', 'true');
    expect(screen.getByTestId('mode-select')).toBeDisabled();

    resolveChange();
    await waitFor(() =>
      expect(screen.getByTestId('mode-select')).toHaveAttribute('data-loading', 'false'),
    );
  });
});
