// info ErrorDiagnosisPanel 组件测试
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ErrorDiagnosisPanel } from '../ErrorDiagnosisPanel';
import type { ErrorPart } from '../../../../types/parts';

// info Mock Drawer 组件
jest.mock('../../../../../../Drawer', () => {
  const MockDrawer = ({
    children,
    title,
    open,
    onClose,
  }: {
    children: React.ReactNode;
    title?: React.ReactNode;
    open?: boolean;
    onClose?: () => void;
  }) => {
    if (!open) return null;
    return (
      <div data-testid="mock-drawer">
        <div data-testid="drawer-title">{title}</div>
        <button data-testid="drawer-close-btn" onClick={onClose}>关闭</button>
        {children}
      </div>
    );
  };
  return { Drawer: MockDrawer };
});

// info 构造测试用 ErrorPart（payload 位于 data 中）
function makeErrorPart(overrides: Partial<ErrorPart['data']> = {}): ErrorPart {
  return {
    id: 'error-1',
    type: 'data-error',
    timestamp: Date.now(),
    data: {
      message: '网络连接失败',
      code: 'NETWORK_ERROR',
      ...overrides,
    },
  };
}

describe('ErrorDiagnosisPanel', () => {
  const defaultProps = {
    visible: true,
    onClose: jest.fn(),
    part: makeErrorPart(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('visible=true 时渲染 Drawer', () => {
    render(<ErrorDiagnosisPanel {...defaultProps} />);
    expect(screen.getByTestId('mock-drawer')).toBeInTheDocument();
  });

  it('visible=false 时不渲染', () => {
    const { container } = render(<ErrorDiagnosisPanel {...defaultProps} visible={false} />);
    expect(container.querySelector('[data-testid="mock-drawer"]')).not.toBeInTheDocument();
  });

  it('标题显示错误诊断', () => {
    render(<ErrorDiagnosisPanel {...defaultProps} />);
    expect(screen.getByTestId('drawer-title')).toHaveTextContent('错误诊断');
  });

  it('点击关闭按钮触发 onClose', () => {
    const onClose = jest.fn();
    render(<ErrorDiagnosisPanel {...defaultProps} onClose={onClose} />);
    fireEvent.click(screen.getByTestId('drawer-close-btn'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('显示错误分类标签', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '连接失败' });
    render(<ErrorDiagnosisPanel {...defaultProps} part={part} />);
    expect(screen.getByText('网络错误')).toBeInTheDocument();
  });

  it('显示错误消息', () => {
    const part = makeErrorPart({ message: '自定义错误消息' });
    render(<ErrorDiagnosisPanel {...defaultProps} part={part} />);
    // info 错误消息在摘要区域和技术详情区域各出现一次
    const errorMessages = screen.getAllByText('自定义错误消息');
    expect(errorMessages.length).toBeGreaterThanOrEqual(1);
  });

  it('显示建议解决方案区域', () => {
    render(<ErrorDiagnosisPanel {...defaultProps} />);
    expect(screen.getByText('建议解决方案')).toBeInTheDocument();
  });

  it('显示排查步骤区域', () => {
    render(<ErrorDiagnosisPanel {...defaultProps} />);
    expect(screen.getByText('排查步骤')).toBeInTheDocument();
  });

  it('显示技术详情区域', () => {
    render(<ErrorDiagnosisPanel {...defaultProps} />);
    expect(screen.getByText('技术详情')).toBeInTheDocument();
  });

  it('技术详情显示错误码', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR' });
    render(<ErrorDiagnosisPanel {...defaultProps} part={part} />);
    expect(screen.getByText(/NETWORK_ERROR/)).toBeInTheDocument();
  });

  it('有 onRetry 时显示重试按钮（解决方案列表 + 底部）', () => {
    const onRetry = jest.fn();
    render(<ErrorDiagnosisPanel {...defaultProps} onRetry={onRetry} />);
    const retryButtons = screen.getAllByRole('button', { name: /重\s*试/ });
    // info 解决方案列表有一个"重试"按钮，底部也有一个"重试"按钮
    expect(retryButtons.length).toBe(2);
  });

  it('无 onRetry 时底部不显示重试按钮，但解决方案列表仍显示重试操作', () => {
    render(<ErrorDiagnosisPanel {...defaultProps} />);
    // info 即使无 onRetry，解决方案列表中 actionType=retry 的项仍显示 actionLabel="重试"
    const retryButtons = screen.queryAllByRole('button', { name: /重\s*试/ });
    // info 解决方案列表中有一个"重试"按钮（默认样式，非 primary）
    expect(retryButtons.length).toBe(1);
  });

  it('点击底部重试按钮调用 onRetry', () => {
    const onRetry = jest.fn();
    render(<ErrorDiagnosisPanel {...defaultProps} onRetry={onRetry} />);
    // info 获取所有重试按钮，点击最后一个（底部重试按钮）
    const retryButtons = screen.getAllByRole('button', { name: /重\s*试/ });
    fireEvent.click(retryButtons[retryButtons.length - 1]);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('显示解决方案列表项', () => {
    const part = makeErrorPart({ code: 'NETWORK_ERROR', message: '连接失败' });
    render(<ErrorDiagnosisPanel {...defaultProps} part={part} />);
    // info 网络错误至少有一个解决方案
    const solutionItems = screen.getAllByRole('listitem');
    expect(solutionItems.length).toBeGreaterThan(0);
  });

  it('排查步骤以有序列表渲染', () => {
    render(<ErrorDiagnosisPanel {...defaultProps} />);
    const steps = screen.getAllByRole('listitem');
    expect(steps.length).toBeGreaterThan(0);
  });
});