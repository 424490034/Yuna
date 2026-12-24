/**
 * ToolFields.test — 工具参数字段测试
 * 覆盖：DeepSeek Harness 权限警告/预设回调（字段渲染）+ Codex 开关交互回调（toggle）
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { DeepSeekHarnessFields } from '../../../../../../../../agent-chat/src/components/settings/codeCli/dialogs/toolFields/DeepSeekHarnessFields';
import { CodexFields } from '../../../../../../../../agent-chat/src/components/settings/codeCli/dialogs/toolFields/CodexFields';

// info 以 I18nProvider 包裹渲染（组件可见文案依赖 useI18n 上下文）
function renderWithI18n(ui: React.ReactElement): ReturnType<typeof render> {
  return render(<I18nProvider>{ui}</I18nProvider>);
}

// info antd Select 用原生 select mock，聚焦 DSH 字段的归一化与 onChange 合并逻辑
jest.mock('antd', () => {
  const actual = jest.requireActual('antd') as typeof import('antd');
  // info 原生 select mock 组件（按 aria-label 定位）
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

describe('DeepSeekHarnessFields', () => {
  // info 变更回调 mock
  const onChange = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('danger-full-access 权限模式下展示高危警告', () => {
    renderWithI18n(
      <DeepSeekHarnessFields
        config={{ agentPreset: 'standard', permissionMode: 'danger-full-access' }}
        onChange={onChange}
      />,
    );

    // info antd Alert 无 role="alert"，按危险权限提示文案断言
    expect(screen.getByText(/读写工作区外/)).toBeTruthy();
  });

  it('选择 Agent 预设后以归一化后的完整设置触发 onChange', () => {
    renderWithI18n(<DeepSeekHarnessFields config={{}} onChange={onChange} />);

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

describe('CodexFields', () => {
  // info 变更回调 mock
  const onChange = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('config 为空时切换目标模式开关写入 goalMode: true', () => {
    renderWithI18n(<CodexFields config={{}} onChange={onChange} />);

    // info 首个开关为目标模式，点击后写入 goalMode: true
    fireEvent.click(screen.getAllByRole('switch')[0]);

    expect(onChange).toHaveBeenCalledWith({ goalMode: true });
  });

  it('goalMode 已开启时切换开关移除键', () => {
    renderWithI18n(<CodexFields config={{ goalMode: true }} onChange={onChange} />);

    // info 反向切换：已有 goalMode 时点击关闭，键被移除
    fireEvent.click(screen.getAllByRole('switch')[0]);

    expect(onChange).toHaveBeenCalledWith({});
  });
});
