// info ErrorBlock 组件测试 - 验证错误卡片渲染与交互
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ErrorPart } from '../../../../types/parts';
import { ErrorBlock } from '../ErrorBlock';

/** 构建测试用 ErrorPart 工厂函数（payload 位于 data 中） */
function makeErrorPart(overrides: Partial<ErrorPart['data']> = {}): ErrorPart {
  return {
    id: 'test-error',
    type: 'data-error',
    timestamp: Date.now(),
    data: {
      message: '测试错误消息',
      ...overrides,
    },
  };
}

describe('ErrorBlock', () => {
  // info 测试 1: 渲染错误消息
  it('渲染错误消息', () => {
    const part = makeErrorPart({ message: '网络连接失败' });
    render(<ErrorBlock part={part} />);
    expect(screen.getByText('网络连接失败')).toBeInTheDocument();
  });

  // info 测试 2: 显示分类标签
  it('显示分类标签', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '连接被拒绝' });
    render(<ErrorBlock part={part} />);
    // info 分类标签在 ErrorLabel span 中
    expect(screen.getByText('网络错误')).toBeInTheDocument();
  });

  // info 测试 3: retryable 为 true 且有 onRetry 时显示重试按钮
  it('retryable 为 true 且有 onRetry 时显示重试按钮', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '网络错误', retryable: true });
    const onRetry = jest.fn();
    render(<ErrorBlock part={part} onRetry={onRetry} />);
    // info antd Button 中文会加空格"重 试"，用 role+name 匹配
    expect(screen.getByRole('button', { name: /重\s*试/ })).toBeInTheDocument();
  });

  // info 测试 4: retryable 为 false 时不显示重试按钮
  it('retryable 为 false 时不显示重试按钮', () => {
    const part = makeErrorPart({ code: 'MODEL_NOT_FOUND', message: '模型不存在', retryable: false });
    render(<ErrorBlock part={part} onRetry={jest.fn()} />);
    expect(screen.queryByRole('button', { name: /重\s*试/ })).not.toBeInTheDocument();
  });

  // info 测试 5: 点击重试按钮调用 onRetry
  it('点击重试按钮调用 onRetry', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '网络错误', retryable: true });
    const onRetry = jest.fn();
    render(<ErrorBlock part={part} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  // info 测试 6: 点击详情按钮展开/折叠错误详情
  it('点击详情按钮展开/折叠错误详情', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '连接失败' });
    render(<ErrorBlock part={part} />);
    // info 初始状态无详情
    expect(screen.queryByText(/错误码/)).not.toBeInTheDocument();
    // info 点击展开（antd 中文加空格）
    fireEvent.click(screen.getByRole('button', { name: /查看详情/ }));
    expect(screen.getByText(/错误码: NETWORK_ERROR/)).toBeInTheDocument();
    // info 点击收起
    fireEvent.click(screen.getByRole('button', { name: /收起详情/ }));
    expect(screen.queryByText(/错误码/)).not.toBeInTheDocument();
  });

  // info 测试 7: 无 code 时不显示详情按钮
  it('无 code 时不显示详情按钮', () => {
    const part = makeErrorPart({ message: '网络错误' });
    render(<ErrorBlock part={part} />);
    expect(screen.queryByRole('button', { name: /查看详情/ })).not.toBeInTheDocument();
  });

  // info 测试 8: 显示诊断按钮
  it('显示诊断按钮', () => {
    const part = makeErrorPart({ message: '网络错误' });
    render(<ErrorBlock part={part} />);
    expect(screen.getByRole('button', { name: /诊\s*断/ })).toBeInTheDocument();
  });

  // info 测试 9: 点击诊断按钮打开诊断面板
  it('点击诊断按钮打开诊断面板', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '连接失败' });
    render(<ErrorBlock part={part} />);
    // info 初始状态诊断面板不可见
    expect(screen.queryByText('建议解决方案')).not.toBeInTheDocument();
    // info 点击诊断按钮
    fireEvent.click(screen.getByRole('button', { name: /诊\s*断/ }));
    // info 诊断面板显示
    expect(screen.getByText('建议解决方案')).toBeInTheDocument();
  });
});
