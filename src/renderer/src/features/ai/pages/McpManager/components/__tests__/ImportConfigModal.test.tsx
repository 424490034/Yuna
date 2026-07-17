// info ImportConfigModal 测试 — 验证包导入 Tab
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info ResizeObserver polyfill（antd Tabs 依赖）
beforeEach(() => {
  if (typeof window !== 'undefined' && !window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

// info Mock API hooks
const mockImportConfig = jest.fn();
const mockUploadPackage = jest.fn();

jest.mock('../../../../../../apis/aiRuntime/mcp', () => ({
  useMcpImportConfig: () => [{}, mockImportConfig],
  useMcpUploadPackage: () => [{}, mockUploadPackage],
}));

// info Mock antd message
jest.mock('antd', () => {
  const actual = jest.requireActual('antd');
  return {
    ...actual,
    message: {
      success: jest.fn(),
      warning: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
    },
  };
});

import { ImportConfigModal } from '../ImportConfigModal';

describe('ImportConfigModal - Package Import Tab', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('默认渲染 JSON 导入 Tab', () => {
    render(
      <ImportConfigModal
        open={true}
        onClose={jest.fn()}
        onRefresh={jest.fn()}
      />,
    );
    expect(screen.getByText('JSON 导入')).toBeInTheDocument();
    expect(screen.getByText('包导入')).toBeInTheDocument();
  });

  it('切换到包导入 Tab 应显示拖拽区域', () => {
    render(
      <ImportConfigModal
        open={true}
        onClose={jest.fn()}
        onRefresh={jest.fn()}
      />,
    );
    // info 点击包导入 Tab
    fireEvent.click(screen.getByText('包导入'));
    // info 验证拖拽上传提示文字
    expect(screen.getByText('点击或拖拽 .dxt / .mcpb 文件到此处')).toBeInTheDocument();
    expect(screen.getByText('单个文件，最大 100MB')).toBeInTheDocument();
  });

  it('包导入 Tab 下上传按钮默认禁用', () => {
    render(
      <ImportConfigModal
        open={true}
        onClose={jest.fn()}
        onRefresh={jest.fn()}
      />,
    );
    // info 切换到包导入 Tab
    fireEvent.click(screen.getByText('包导入'));
    // info 验证上传按钮存在且禁用
    const uploadButton = screen.getByText('上传并导入');
    expect(uploadButton).toBeInTheDocument();
    expect(uploadButton.closest('button')).toBeDisabled();
  });

  it('JSON 导入 Tab 下显示导入按钮', () => {
    render(
      <ImportConfigModal
        open={true}
        onClose={jest.fn()}
        onRefresh={jest.fn()}
      />,
    );
    // info JSON 导入 Tab 默认激活，显示导入按钮
    expect(screen.getByText(/导入 \d+ 个 Server/)).toBeInTheDocument();
  });

  it('切换 Tab 时底部按钮应动态切换', () => {
    render(
      <ImportConfigModal
        open={true}
        onClose={jest.fn()}
        onRefresh={jest.fn()}
      />,
    );
    // info 默认显示 JSON 导入按钮
    expect(screen.getByText(/导入 \d+ 个 Server/)).toBeInTheDocument();
    expect(screen.queryByText('上传并导入')).not.toBeInTheDocument();

    // info 切换到包导入 Tab
    fireEvent.click(screen.getByText('包导入'));
    expect(screen.getByText('上传并导入')).toBeInTheDocument();
    expect(screen.queryByText(/导入 \d+ 个 Server/)).not.toBeInTheDocument();
  });

  it('关闭弹窗时重置状态', () => {
    const onClose = jest.fn();
    const { unmount } = render(
      <ImportConfigModal
        open={true}
        onClose={onClose}
        onRefresh={jest.fn()}
      />,
    );
    // info 切换到包导入 Tab
    fireEvent.click(screen.getByText('包导入'));
    expect(screen.getByText('点击或拖拽 .dxt / .mcpb 文件到此处')).toBeInTheDocument();

    // info 卸载组件（模拟关闭弹窗）
    unmount();

    // info 重新挂载（模拟重新打开弹窗）
    render(
      <ImportConfigModal
        open={true}
        onClose={onClose}
        onRefresh={jest.fn()}
      />,
    );
    // info 默认显示 JSON 导入按钮而非上传按钮
    expect(screen.getByText(/导入 \d+ 个 Server/)).toBeInTheDocument();
  });
});