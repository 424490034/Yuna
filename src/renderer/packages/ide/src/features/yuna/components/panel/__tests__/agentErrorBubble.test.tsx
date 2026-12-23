/**
 * AgentErrorBubble 折叠/展开与错误类别提示测试：
 * - 8 行内完整展示，不出现展开提示；
 * - 超过 8 行折叠并显示本地化省略提示，点击后展示全文；
 * - 有结构化错误信息时展示类别标题 / 重置提示 / 处置建议；
 * - 未知类别只给安全兜底标题，不冒充已知类别。
 */

import { fireEvent, render, screen } from '@testing-library/react';

import { AgentErrorBubble } from '../../../../../../../agent-chat/src/components/panel/AgentErrorBubble';
import { ERROR_BUBBLE_MAX_LINES, splitErrorBubbleLines } from '../../../../../../../agent-chat/src/components/panel/errorBubbleLines';

/** 生成指定行数的错误文本 */
function lines(count: number): string {
  return Array.from({ length: count }, (_, index) => `line-${index + 1}`).join('\n');
}

describe('splitErrorBubbleLines', () => {
  it('未超过阈值不折叠', () => {
    const view = splitErrorBubbleLines(lines(ERROR_BUBBLE_MAX_LINES));
    expect(view.collapsed).toBe(false);
    expect(view.hiddenLines).toBe(0);
  });

  it('超过阈值给出省略行数', () => {
    const view = splitErrorBubbleLines(lines(ERROR_BUBBLE_MAX_LINES + 3));
    expect(view.collapsed).toBe(true);
    expect(view.hiddenLines).toBe(3);
    expect(view.visibleText).not.toContain('line-9');
  });

  it('尾部空行不触发折叠', () => {
    expect(splitErrorBubbleLines(`${lines(ERROR_BUBBLE_MAX_LINES)}\n\n`).collapsed).toBe(false);
  });
});

describe('AgentErrorBubble', () => {
  it('短错误完整展示', () => {
    const { container } = render(<AgentErrorBubble content={lines(3)} />);
    expect(container.textContent).toContain('line-3');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('长错误折叠并展开全文', () => {
    render(<AgentErrorBubble content={lines(ERROR_BUBBLE_MAX_LINES + 2)} />);
    const hint = screen.getByRole('button', { name: '… 另有 2 行' });
    expect(screen.queryByText(/line-10/)).toBeNull();
    fireEvent.click(hint);
    expect(screen.getByText(/line-10/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '… 另有 2 行' })).toBeNull();
  });

  it('额度窗口错误展示类别标题、重置提示与处置建议', () => {
    render(
      <AgentErrorBubble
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
    expect(screen.getByText('配额窗口重置后可恢复，请稍后再试。')).toBeInTheDocument();
  });

  it('认证失败错误不展示重置提示', () => {
    render(
      <AgentErrorBubble
        content="AI 服务认证失败，请检查 API Key"
        error={{ code: 'AIRUNTIME_UNAUTHORIZED', statusCode: 401, retryable: false }}
      />,
    );
    expect(screen.getByText('认证失败')).toBeInTheDocument();
    expect(screen.queryByText(/后重试/)).toBeNull();
  });

  it('未知类别只给通用兜底标题', () => {
    render(<AgentErrorBubble content="teapot" error={{ statusCode: 418 }} />);
    expect(screen.getByText('请求失败')).toBeInTheDocument();
    expect(screen.queryByText('用量已达上限')).toBeNull();
  });

  it('无结构化错误信息不展示类别标题', () => {
    render(<AgentErrorBubble content="普通错误" />);
    expect(screen.queryByText('请求失败')).toBeNull();
    expect(screen.getByText('普通错误')).toBeInTheDocument();
  });
});
