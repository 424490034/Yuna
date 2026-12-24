/**
 * AgentErrorBanner 摘要与操作测试：
 * - 横幅正文最多 4 行，transcript 错误气泡仍保持 8 行；
 * - 点击 Dismiss 触发关闭回调；
 * - 重试提交中禁用入口并展示忙碌态；
 * - 无错误内容 / 已关闭时不渲染。
 */

import { fireEvent, render, screen } from '@testing-library/react';

import { AgentErrorBanner } from '../../../../../../../agent-chat/src/components/panel/AgentErrorBanner';
import {
  ERROR_BANNER_MAX_LINES,
  ERROR_BUBBLE_MAX_LINES,
  splitErrorBannerLines,
  splitErrorBubbleLines,
} from '../../../../../../../agent-chat/src/components/panel/errorBubbleLines';

/** 生成指定行数的错误文本 */
function lines(count: number): string {
  return Array.from({ length: count }, (_, index) => `line-${index + 1}`).join('\n');
}

describe('splitErrorBannerLines / splitErrorBubbleLines', () => {
  it('横幅摘要最多 4 行', () => {
    const view = splitErrorBannerLines(lines(ERROR_BANNER_MAX_LINES + 3));
    expect(view.collapsed).toBe(true);
    expect(view.hiddenLines).toBe(3);
    expect(view.visibleText).toContain('line-4');
    expect(view.visibleText).not.toContain('line-5');
  });

  it('transcript 错误气泡保持 8 行', () => {
    const view = splitErrorBubbleLines(lines(ERROR_BUBBLE_MAX_LINES + 2));
    expect(view.collapsed).toBe(true);
    expect(view.hiddenLines).toBe(2);
    expect(view.visibleText).toContain('line-8');
    expect(view.visibleText).not.toContain('line-9');
  });

  it('横幅与 transcript 阈值常量按场景拆分', () => {
    expect(ERROR_BANNER_MAX_LINES).toBe(4);
    expect(ERROR_BUBBLE_MAX_LINES).toBe(8);
  });
});

describe('AgentErrorBanner', () => {
  it('长错误只展示 4 行与省略提示', () => {
    render(<AgentErrorBanner content={lines(ERROR_BANNER_MAX_LINES + 2)} />);
    expect(screen.getByText(/line-4/)).toBeInTheDocument();
    expect(screen.queryByText(/line-5/)).toBeNull();
    expect(screen.getByText('… 另有 2 行')).toBeInTheDocument();
  });

  it('点击 Dismiss 触发关闭回调', () => {
    const onDismiss = jest.fn();
    render(<AgentErrorBanner content="boom" onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole('button', { name: '关闭此提示' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('重试提交中禁用入口并展示忙碌态', () => {
    const onRetry = jest.fn();
    render(<AgentErrorBanner content="boom" retrying onRetry={onRetry} />);
    const button = screen.getByRole('button', { name: '重试中…' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('结构化错误展示类别标题与重置提示', () => {
    render(
      <AgentErrorBanner
        content="AI 用量已达上限，配额窗口重置后可恢复，请稍后重试"
        error={{
          code: 'AIRUNTIME_RATE_LIMITED',
          statusCode: 429,
          retryable: false,
          retryAfterMs: 5 * 60 * 1000,
        }}
      />,
    );
    expect(screen.getByText('用量已达上限')).toBeInTheDocument();
    expect(screen.getByText('建议 5 分钟后重试。')).toBeInTheDocument();
  });

  it('无错误内容不渲染', () => {
    const { container } = render(<AgentErrorBanner content="   " />);
    expect(container.firstChild).toBeNull();
  });

  it('已关闭时不渲染', () => {
    const { container } = render(<AgentErrorBanner content="boom" dismissed />);
    expect(container.firstChild).toBeNull();
  });
});
