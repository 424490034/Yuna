// info antdSelectMock — 测试用 antd Select 桩（避免弹层/虚拟列表在 jsdom 留下句柄）
export function createAntdSelectMock(
  ReactActual: typeof import('react'),
): Record<string, unknown> {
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
}
