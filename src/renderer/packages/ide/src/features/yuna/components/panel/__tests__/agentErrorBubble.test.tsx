/**
 * AgentErrorBubble 折叠/展开测试：
 * - 8 行内完整展示，不出现展开提示；
 * - 超过 8 行折叠并显示 `… +N more lines`；
 * - 点击提示后展示全文。
 */

import { fireEvent, render, screen } from '@testing-library/react';

import { AgentErrorBubble } from '../AgentErrorBubble';
import { ERROR_BUBBLE_MAX_LINES, splitErrorBubbleLines } from '../errorBubbleLines';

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
    const hint = screen.getByRole('button', { name: '… +2 more lines' });
    expect(screen.queryByText(/line-10/)).toBeNull();
    fireEvent.click(hint);
    expect(screen.getByText(/line-10/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '… +2 more lines' })).toBeNull();
  });
});
