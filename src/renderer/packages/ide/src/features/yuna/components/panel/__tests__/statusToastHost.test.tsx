/**
 * 状态提示宿主组件测：提示渲染、动作按钮回调与关闭。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StatusToastHost } from '../StatusToastHost';
import { dismissAllStatusToasts, showStatusToast } from '../../../utils/statusToastStore';

describe('StatusToastHost', () => {
  beforeEach(() => {
    dismissAllStatusToasts();
  });

  afterEach(() => {
    dismissAllStatusToasts();
  });

  it('渲染提示正文与动作按钮，点击动作后执行回调并关闭提示', () => {
    const run = jest.fn();
    render(<StatusToastHost />);

    act(() => {
      showStatusToast({ message: '已回退 2 轮', action: { label: '撤销', run }, ttlMs: 0 });
    });

    expect(screen.getByText('已回退 2 轮')).toBeInTheDocument();
    const actionButton = screen.getByRole('button', { name: '撤销' });
    fireEvent.click(actionButton);

    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('已回退 2 轮')).toBeNull();
  });

  it('无提示时不渲染宿主节点', () => {
    const { container } = render(<StatusToastHost />);
    expect(container.querySelector('.ref-status-toast-host')).toBeNull();
  });
});
