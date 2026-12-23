/**
 * 状态提示宿主组件测：语气渲染、同 key 合并、动作单次触发与关闭。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StatusToastHost } from '../../../../../../../agent-chat/src/components/panel/StatusToastHost';
import { dismissAllStatusToasts, showStatusToast } from '../../../../../../../agent-chat/src/utils/statusToastStore';

/** 推进合并窗口，让缓冲提示落盘 */
function flushToastWindow(): void {
  act(() => {
    jest.advanceTimersByTime(200);
  });
}

describe('StatusToastHost', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    dismissAllStatusToasts();
  });

  afterEach(() => {
    dismissAllStatusToasts();
    jest.useRealTimers();
  });

  it('渲染语气图标与正文', () => {
    render(<StatusToastHost />);

    act(() => {
      showStatusToast({ message: '已回退 2 轮', tone: 'success', ttlMs: 0 });
    });
    flushToastWindow();

    const row = document.querySelector('.ref-status-toast--success');
    expect(row).not.toBeNull();
    expect(screen.getByText('已回退 2 轮')).toBeInTheDocument();
    expect(row?.querySelector('.ref-status-toast__icon')).not.toBeNull();
  });

  it('同一 dedupeKey 在窗口内合并为一行并展示最新正文', () => {
    render(<StatusToastHost />);

    act(() => {
      showStatusToast({ message: '第一次', dedupeKey: 'save', ttlMs: 0 });
      showStatusToast({ message: '第二次', dedupeKey: 'save', ttlMs: 0 });
    });
    flushToastWindow();

    expect(screen.queryByText('第一次')).toBeNull();
    expect(screen.getByText('第二次')).toBeInTheDocument();
    expect(document.querySelectorAll('.ref-status-toast')).toHaveLength(1);
  });

  it('动作按钮只触发一次并关闭提示', () => {
    const run = jest.fn();
    render(<StatusToastHost />);

    act(() => {
      showStatusToast({ message: '已回退 2 轮', tone: 'info', action: { label: '撤销', run }, ttlMs: 0 });
    });
    flushToastWindow();

    const actionButton = screen.getByRole('button', { name: '撤销' });
    act(() => {
      fireEvent.click(actionButton);
      fireEvent.click(actionButton);
    });

    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('已回退 2 轮')).toBeNull();
  });

  it('无提示时不渲染宿主节点', () => {
    const { container } = render(<StatusToastHost />);
    expect(container.querySelector('.ref-status-toast-host')).toBeNull();
  });
});
