// info MessageErrorBoundary 测试 - 验证错误边界捕获与重试
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MessageErrorBoundary } from '../MessageErrorBoundary';

/** 正常子组件 */
const NormalChild: React.FC = () => <div data-testid="normal-child">正常内容</div>;

/** 抛出错误的子组件 */
const ThrowChild: React.FC<{ message?: string }> = ({ message = '子组件崩溃' }) => {
  throw new Error(message);
};

/** 可切换的子组件容器 - 通过 key 重置内部状态来控制是否抛出错误 */
const ToggleContainer: React.FC<{ shouldThrow: boolean; message?: string }> = ({ shouldThrow, message }) => {
  if (shouldThrow) {
    return <ThrowChild message={message} />;
  }
  return <NormalChild />;
};

describe('MessageErrorBoundary', () => {
  // info 测试 1: 正常渲染子组件
  it('正常渲染子组件', () => {
    render(
      <MessageErrorBoundary>
        <NormalChild />
      </MessageErrorBoundary>,
    );
    expect(screen.getByTestId('normal-child')).toBeInTheDocument();
  });

  // info 测试 2: 子组件抛出错误时显示错误卡片（BlockErrorFallback 渲染错误消息）
  it('子组件抛出错误时显示错误卡片', () => {
    // info 抑制 console.error 输出
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <MessageErrorBoundary>
        <ThrowChild message="渲染崩溃了" />
      </MessageErrorBoundary>,
    );
    // info BlockErrorFallback 显示 error.message 作为错误文本
    expect(screen.getByText('渲染崩溃了')).toBeInTheDocument();
    expect(screen.queryByTestId('normal-child')).not.toBeInTheDocument();
    spy.mockRestore();
  });

  // info 测试 3: 点击重试重置状态
  it('点击重试重置状态', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const onRetry = jest.fn();
    const { rerender } = render(
      <MessageErrorBoundary onRetry={onRetry}>
        <ToggleContainer shouldThrow={true} />
      </MessageErrorBoundary>,
    );
    // info 错误状态 — BlockErrorFallback 显示 error.message
    expect(screen.getByText('子组件崩溃')).toBeInTheDocument();
    // info 先切换为不抛错的子组件（防止重试后立即再次崩溃）
    rerender(
      <MessageErrorBoundary onRetry={onRetry}>
        <ToggleContainer shouldThrow={false} />
      </MessageErrorBoundary>,
    );
    // info 点击重试
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    // info 验证恢复正常渲染
    expect(screen.getByTestId('normal-child')).toBeInTheDocument();
    spy.mockRestore();
  });

  // info 测试 4: 无 error.message 时显示默认消息（BlockErrorFallback 回退为"渲染异常"）
  it('无 error.message 时显示默认消息', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <MessageErrorBoundary>
        <ThrowChild message="" />
      </MessageErrorBoundary>,
    );
    // info BlockErrorFallback 在 error.message 为空时回退显示 "渲染异常"
    expect(screen.getByText('渲染异常')).toBeInTheDocument();
    spy.mockRestore();
  });
});