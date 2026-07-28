// info ContextUsageSummary 组件测试 — 验证汇总卡片渲染与交互

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ContextUsageSummary } from '../ContextUsageSummary';
import type { YuanUIMessage } from '../../../../types/message';

/** 构建测试用消息 */
function makeMessage(overrides: Partial<YuanUIMessage> = {}): YuanUIMessage {
  return {
    id: 'msg-1',
    role: 'user',
    content: 'test',
    parts: [],
    metadata: {
      stats: {
        inputTokens: 100,
        outputTokens: 50,
      },
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('ContextUsageSummary', () => {
  it('空消息列表不渲染', () => {
    const { container } = render(<ContextUsageSummary messages={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('显示消息数量', () => {
    const msg = makeMessage();
    render(<ContextUsageSummary messages={[msg]} />);
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('显示输入 token 数', () => {
    const msg = makeMessage({ metadata: { stats: { inputTokens: 200, outputTokens: 50 } } });
    render(<ContextUsageSummary messages={[msg]} />);
    // info 输入 token 使用 formatNumber，200 显示为 "200"
    expect(screen.getByText('200')).toBeInTheDocument();
  });

  it('显示上下文窗口百分比', () => {
    const msg = makeMessage({ metadata: { stats: { inputTokens: 64000, outputTokens: 0 } } });
    render(<ContextUsageSummary messages={[msg]} contextWindowSize={128000} />);
    // info 百分比文本被分割为多段，使用函数匹配器
    expect(screen.getByText((content) => content.includes('50') && content.includes('%'))).toBeInTheDocument();
  });

  it('紧凑模式渲染行内元素', () => {
    const msg = makeMessage();
    const { container } = render(
      <ContextUsageSummary messages={[msg]} compact />,
    );
    // info 紧凑模式使用 inline-flex 容器
    expect(container.firstChild).toBeInTheDocument();
  });

  it('多条消息正确累加', () => {
    const msgs = [
      makeMessage({ id: 'msg-1', metadata: { stats: { inputTokens: 100, outputTokens: 50 } } }),
      makeMessage({ id: 'msg-2', metadata: { stats: { inputTokens: 200, outputTokens: 80 } } }),
    ];
    render(<ContextUsageSummary messages={msgs} />);
    // info 总 token = 100 + 200 + 50 + 80 = 430
    expect(screen.getByText('430')).toBeInTheDocument();
  });

  it('有缓存数据时显示缓存标签', () => {
    const msg = makeMessage({
      metadata: { stats: { inputTokens: 100, outputTokens: 50, cacheTokens: 30 } },
    });
    render(<ContextUsageSummary messages={[msg]} />);
    // info 缓存 token 30 显示为 "30"
    expect(screen.getByText('30')).toBeInTheDocument();
  });

  it('有成本数据时显示成本', () => {
    const msg = makeMessage({
      metadata: { stats: { inputTokens: 100, outputTokens: 50, estimatedCost: 0.001 } },
    });
    render(<ContextUsageSummary messages={[msg]} />);
    expect(screen.getByText(/\$0\.0010/)).toBeInTheDocument();
  });
});