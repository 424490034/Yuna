/**
 * 本地模型导航「窗口」按钮布局：外层容器拉伸按钮，使其与上方设置按钮同宽居中。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { WindowActionsMenu } from '../components/plinth/WindowActionsMenu';

describe('WindowActionsMenu 布局', () => {
  it('外层容器纵向拉伸窗口按钮，避免收缩后偏到导航栏左侧', () => {
    render(<WindowActionsMenu />);
    // 窗口操作按钮
    const windowButton = screen.getByRole('button', { name: '窗口操作' });
    // 按钮外层定位容器
    const wrap = windowButton.parentElement;
    expect(wrap).not.toBeNull();
    // 外层容器计算样式
    const wrapStyle = getComputedStyle(wrap as HTMLElement);
    expect(wrapStyle.display).toBe('flex');
    expect(wrapStyle.flexDirection).toBe('column');
    expect(wrapStyle.alignItems).toBe('stretch');
  });
});
