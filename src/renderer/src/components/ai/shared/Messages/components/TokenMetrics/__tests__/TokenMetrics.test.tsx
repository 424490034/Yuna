// info TokenMetrics 组件测试 - 验证 Token 指标展示
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { MessageStats } from '../../../../types/message';
import { TokenMetrics } from '../TokenMetrics';

/** 构建测试用 MessageStats 工厂函数 */
function makeStats(overrides: Partial<MessageStats> = {}): MessageStats {
  return {
    inputTokens: 100,
    outputTokens: 200,
    durationMs: 2000,
    cacheTokens: 50,
    ...overrides,
  };
}

describe('TokenMetrics', () => {
  // info 测试 1: 显示输入 token 数
  it('显示输入 token 数', () => {
    const stats = makeStats({ inputTokens: 150 });
    render(<TokenMetrics stats={stats} />);
    expect(screen.getByText('150')).toBeInTheDocument();
  });

  // info 测试 2: 显示输出 token 数
  it('显示输出 token 数', () => {
    const stats = makeStats({ outputTokens: 300 });
    render(<TokenMetrics stats={stats} />);
    expect(screen.getByText('300')).toBeInTheDocument();
  });

  // info 测试 3: 有 durationMs 时计算 tokens/s
  it('有 durationMs 时计算 tokens/s', () => {
    const stats = makeStats({ outputTokens: 200, durationMs: 2000 });
    render(<TokenMetrics stats={stats} />);
    // info 200 tokens / 2s = 100.0 t/s - 值和标签在独立 span 中
    expect(screen.getByText('100.0')).toBeInTheDocument();
    expect(screen.getByText('t/s')).toBeInTheDocument();
  });

  // info 测试 4: 无 durationMs 时不显示 tokens/s
  it('无 durationMs 时不显示 tokens/s', () => {
    const stats = makeStats({ outputTokens: 200, durationMs: undefined });
    render(<TokenMetrics stats={stats} />);
    expect(screen.queryByText('t/s')).not.toBeInTheDocument();
  });

  // info 测试 5: 有 cacheTokens 时显示缓存命中率
  it('有 cacheTokens 时显示缓存命中率', () => {
    const stats = makeStats({ inputTokens: 100, cacheTokens: 50 });
    render(<TokenMetrics stats={stats} />);
    // info 50 / 100 = 50% - 值和标签在独立 span 中
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('缓存')).toBeInTheDocument();
  });

  // info 测试 6: 无 cacheTokens 时不显示缓存命中率
  it('无 cacheTokens 时不显示缓存命中率', () => {
    const stats = makeStats({ inputTokens: 100, cacheTokens: undefined });
    render(<TokenMetrics stats={stats} />);
    expect(screen.queryByText('缓存')).not.toBeInTheDocument();
  });

  // info 测试 7: durationMs 为 0 时不显示 tokens/s（避免除以零）
  it('durationMs 为 0 时不显示 tokens/s', () => {
    const stats = makeStats({ outputTokens: 200, durationMs: 0 });
    render(<TokenMetrics stats={stats} />);
    expect(screen.queryByText('t/s')).not.toBeInTheDocument();
  });

  // info 测试 8: 使用 tokenUsage prop 显示总 token 数
  it('使用 tokenUsage prop 显示总 token 数', () => {
    const stats = makeStats();
    const tokenUsage = { inputTokens: 100, outputTokens: 200, totalTokens: 300 };
    render(<TokenMetrics stats={stats} tokenUsage={tokenUsage} />);
    expect(screen.getByText('300')).toBeInTheDocument();
  });

  // info 测试 9: inputTokens 为 0 时不显示缓存命中率（避免除以零）
  it('inputTokens 为 0 时不显示缓存命中率', () => {
    const stats = makeStats({ inputTokens: 0, cacheTokens: 50 });
    render(<TokenMetrics stats={stats} />);
    expect(screen.queryByText('缓存')).not.toBeInTheDocument();
  });

  // info 测试 10: 有 ttftMs 且 >=1000 时显示为秒
  it('有 ttftMs 且 >=1000 时显示为秒', () => {
    const stats = makeStats({ ttftMs: 1500 });
    render(<TokenMetrics stats={stats} />);
    expect(screen.getByText('TTFT')).toBeInTheDocument();
    expect(screen.getByText('1.5s')).toBeInTheDocument();
  });

  // info 测试 11: 有 ttftMs 且 <1000 时显示为毫秒
  it('有 ttftMs 且 <1000 时显示为毫秒', () => {
    const stats = makeStats({ ttftMs: 500 });
    render(<TokenMetrics stats={stats} />);
    expect(screen.getByText('TTFT')).toBeInTheDocument();
    expect(screen.getByText('500ms')).toBeInTheDocument();
  });

  // info 测试 12: 无 ttftMs 时不显示 TTFT
  it('无 ttftMs 时不显示 TTFT', () => {
    const stats = makeStats({ ttftMs: undefined });
    render(<TokenMetrics stats={stats} />);
    expect(screen.queryByText('TTFT')).not.toBeInTheDocument();
  });

  // info 测试 13: 有 estimatedCost 时显示估算成本
  it('有 estimatedCost 时显示估算成本', () => {
    const stats = makeStats({ estimatedCost: 0.0023 });
    render(<TokenMetrics stats={stats} />);
    expect(screen.getByText('$0.0023')).toBeInTheDocument();
  });

  // info 测试 14: 无 estimatedCost 时不显示成本
  it('无 estimatedCost 时不显示成本', () => {
    const stats = makeStats({ estimatedCost: undefined });
    render(<TokenMetrics stats={stats} />);
    expect(screen.queryByText('$')).not.toBeInTheDocument();
  });
});
