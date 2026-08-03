// info ClaudePermissionModeSelector 组件测试
// info 验证 5 档权限模式选择器渲染和交互

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ClaudePermissionModeSelector } from '../ClaudePermissionModeSelector';

// info 测试组：ClaudePermissionModeSelector 基本渲染
describe('ClaudePermissionModeSelector', () => {
  const defaultProps = {
    value: 'default' as const,
    onChange: jest.fn(),
    visible: true,
  };

  // info 测试用例：visible 时渲染 5 个权限模式选项
  it('visible 时渲染 5 个权限模式选项', () => {
    render(<ClaudePermissionModeSelector {...defaultProps} />);
    expect(screen.getByText('Default')).toBeInTheDocument();
    expect(screen.getByText('Accept Edits')).toBeInTheDocument();
    expect(screen.getByText('Bypass Permissions')).toBeInTheDocument();
    expect(screen.getByText('Plan')).toBeInTheDocument();
    expect(screen.getByText('Auto')).toBeInTheDocument();
  });

  // info 测试用例：visible 为 false 时不渲染
  it('visible 为 false 时不渲染', () => {
    render(<ClaudePermissionModeSelector {...defaultProps} visible={false} />);
    expect(screen.queryByText('Default')).not.toBeInTheDocument();
  });

  // info 测试用例：选择模式时触发 onChange
  it('选择模式时触发 onChange', () => {
    const onChange = jest.fn();
    render(<ClaudePermissionModeSelector {...defaultProps} onChange={onChange} />);
    fireEvent.click(screen.getByText('Auto'));
    expect(onChange).toHaveBeenCalledWith('auto');
  });
});