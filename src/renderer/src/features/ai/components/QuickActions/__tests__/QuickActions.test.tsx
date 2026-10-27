// info QuickActions 组件测试 — 以字面量断言默认分组、点击回填、自定义覆盖与空态
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { QuickActions } from '../index';

// info 默认分组的字面标题（按渲染顺序）
const EXPECTED_TITLES = ['快捷操作', '功能指南'];
// info 默认分组每组的字面条数
const EXPECTED_COUNTS = [5, 3];
// info 点击断言使用的字面指令文案
const EXPECTED_FIRST_LABEL = '总结页面';
// info 点击断言期望收到的字面 prompt
const EXPECTED_FIRST_PROMPT = '请总结当前页面的核心内容';

describe('QuickActions', () => {
  // info 默认分组 — 标题顺序与每组条数均为字面期望
  it('按固定顺序渲染默认分组的标题与每组条数', () => {
    render(<QuickActions onSelect={jest.fn()} />);

    // info 共两个字面分组
    const groups = screen.getAllByRole('group');
    expect(groups).toHaveLength(2);

    // info 逐组断言标题与条数
    EXPECTED_TITLES.forEach((title, index) => {
      const group = groups[index];
      expect(group).toHaveAccessibleName(title);
      expect(within(group).getByText(title)).toBeInTheDocument();
      expect(within(group).getAllByRole('button')).toHaveLength(
        EXPECTED_COUNTS[index],
      );
    });
  });

  // info 点击指定指令 — onSelect 收到该条字面 prompt
  it('点击指定快捷指令后 onSelect 收到该字面 prompt', () => {
    const onSelect = jest.fn();
    render(<QuickActions onSelect={onSelect} />);

    // info 点击“总结页面”
    fireEvent.click(
      screen.getByRole('button', { name: EXPECTED_FIRST_LABEL }),
    );

    // info 只回调一次且参数为字面 prompt
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(EXPECTED_FIRST_PROMPT);
  });

  // info 自定义分组 — 覆盖默认数据
  it('传入自定义分组时覆盖默认分组', () => {
    render(
      <QuickActions
        groups={[
          {
            key: 'custom-group',
            title: '自定义分组',
            items: [
              { key: 'custom-1', label: '自定义指令一', prompt: '字面 prompt 一' },
              { key: 'custom-2', label: '自定义指令二', prompt: '字面 prompt 二' },
            ],
          },
        ]}
        onSelect={jest.fn()}
      />,
    );

    // info 自定义标题可见，默认首组标题不可见
    expect(screen.getByText('自定义分组')).toBeInTheDocument();
    expect(screen.queryByText('快捷操作')).not.toBeInTheDocument();

    // info 仅渲染自定义分组的两个按钮
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  // info 空分组数组 — 不渲染容器
  it('分组数组为空时不渲染容器', () => {
    const { container } = render(
      <QuickActions groups={[]} onSelect={jest.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  // info 分组存在但全部子项为空 — 同样不渲染容器
  it('全部分组子项为空时不渲染容器', () => {
    const { container } = render(
      <QuickActions
        groups={[
          { key: 'empty-1', title: '空分组一', items: [] },
          { key: 'empty-2', title: '空分组二', items: [] },
        ]}
        onSelect={jest.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  // info 无障碍 — 快捷指令使用可聚焦的 button 语义
  it('快捷指令按钮可通过键盘聚焦', () => {
    render(<QuickActions onSelect={jest.fn()} />);

    // info 取首个按钮并主动聚焦
    const button = screen.getAllByRole('button')[0];
    button.focus();

    // info 按钮可聚焦且类型为 button，避免触发表单提交
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('type', 'button');
  });
});
