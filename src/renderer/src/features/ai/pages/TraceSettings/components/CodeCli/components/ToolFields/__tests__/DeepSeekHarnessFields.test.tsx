// info DeepSeek Harness 工具参数字段测试（危险权限警告 + Agent 预设变更传播）
// info 同步自 cherry-studio 的 DeepSeekHarnessConfigFields.test.tsx，按 yuan 的 antd 字段组件适配
// info 用原生 select mock antd Select，聚焦 DSH 字段的归一化与 onChange 合并逻辑（Alert 保持真实 antd）

jest.mock('antd', () => {
  const actual = jest.requireActual('antd') as typeof import('antd');
  const React = jest.requireActual('react') as typeof import('react');
  const MockSelect = ({
    value,
    options,
    onChange,
    placeholder,
  }: {
    value?: string;
    options: { label: string; value: string }[];
    onChange: (value: string) => void;
    placeholder?: string;
  }) => (
    <select
      aria-label={placeholder}
      data-testid="dsh-select"
      value={value}
      onChange={(event) => onChange((event.target as HTMLSelectElement).value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
  return { ...actual, Select: MockSelect };
});

import { fireEvent, render, screen } from '@testing-library/react';
import { DeepSeekHarnessFields } from '../DeepSeekHarnessFields';

describe('DeepSeekHarnessFields', () => {
  const onChange = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('danger-full-access 权限模式下展示高危警告', () => {
    render(
      <DeepSeekHarnessFields
        config={{ agentPreset: 'standard', permissionMode: 'danger-full-access' }}
        onChange={onChange}
      />,
    );

    // info antd Alert 无 role="alert"，按危险权限提示文案断言
    expect(screen.getByText(/允许读写工作区外/)).toBeTruthy();
  });

  it('选择 Agent 预设后以归一化后的完整设置触发 onChange', () => {
    render(<DeepSeekHarnessFields config={{}} onChange={onChange} />);

    // info 从 mock 下拉选中「标准」，期望合并归一化设置（permissionMode 回退默认）
    fireEvent.change(screen.getByLabelText('选择 Agent 预设'), {
      target: { value: 'standard' },
    });

    expect(onChange).toHaveBeenCalledWith({
      agentPreset: 'standard',
      permissionMode: 'workspace-write',
    });
  });
});