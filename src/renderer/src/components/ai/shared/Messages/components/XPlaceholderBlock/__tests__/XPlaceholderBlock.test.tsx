// info XPlaceholderBlock 组件测试 - 验证四种占位状态、计时器和 shimmer 骨架屏动画
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

import { XPlaceholderBlock } from '../XPlaceholderBlock';
import type { PlaceholderStatus } from '../XPlaceholderBlock.types';

/** 渲染组件并返回容器 */
function renderPlaceholder(status: PlaceholderStatus, showTimer?: boolean) {
  return render(<XPlaceholderBlock status={status} showTimer={showTimer} />);
}

describe('XPlaceholderBlock', () => {
  // info 测试 1: thinking 状态显示"思考中"标签
  it('thinking 状态显示"思考中"标签', () => {
    renderPlaceholder('thinking');
    expect(screen.getByText('思考中')).toBeInTheDocument();
  });

  // info 测试 2: connecting 状态显示"连接中"标签
  it('connecting 状态显示"连接中"标签', () => {
    renderPlaceholder('connecting');
    expect(screen.getByText('连接中')).toBeInTheDocument();
  });

  // info 测试 3: waiting 状态显示"等待中"标签
  it('waiting 状态显示"等待中"标签', () => {
    renderPlaceholder('waiting');
    expect(screen.getByText('等待中')).toBeInTheDocument();
  });

  // info 测试 4: searching 状态显示"搜索中"标签
  it('searching 状态显示"搜索中"标签', () => {
    renderPlaceholder('searching');
    expect(screen.getByText('搜索中')).toBeInTheDocument();
  });

  // info 测试 5: showTimer 为 true 时显示计时器
  it('showTimer 为 true 时显示计时器', () => {
    renderPlaceholder('thinking', true);
    // info 计时器初始值应为 0s
    expect(screen.getByText('0s')).toBeInTheDocument();
  });

  // info 测试 6: showTimer 为 false 时不显示计时器
  it('showTimer 为 false 时不显示计时器', () => {
    renderPlaceholder('thinking', false);
    // info 不应存在 0s 文本
    expect(screen.queryByText('0s')).not.toBeInTheDocument();
  });

  // info 测试 7: 渲染 shimmer 骨架屏条
  it('渲染 shimmer 骨架屏条', () => {
    const { container } = renderPlaceholder('thinking');
    // info shimmer 条使用 data-testid 标识
    const shimmerBars = container.querySelectorAll('[data-testid="shimmer-bar"]');
    // info 应渲染 3 条 shimmer 条
    expect(shimmerBars).toHaveLength(3);
  });

  // info 测试 8: 显示状态描述文本
  it('显示状态描述文本', () => {
    renderPlaceholder('thinking');
    expect(screen.getByText('AI 正在思考...')).toBeInTheDocument();
  });

  // info 测试 9: 渲染状态图标
  it('渲染状态图标', () => {
    const { container } = renderPlaceholder('thinking');
    // info 状态图标容器存在
    expect(container.querySelector('[data-testid="status-icon"]')).toBeInTheDocument();
  });
});
