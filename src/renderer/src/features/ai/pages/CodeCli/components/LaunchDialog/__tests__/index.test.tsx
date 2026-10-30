// src/renderer/src/features/ai/pages/CodeCli/components/LaunchDialog/__tests__/index.test.tsx
// info LaunchDialog 启动对话框契约测试（自定义工具名渲染 + 未安装禁用启动）
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ReactNode } from 'react';
import { LaunchDialog, type LaunchDialogProps } from '../../LaunchDialog';

// info mock 项目自定义 Modal 为透传容器（避免真实 Modal 依赖 windowWrapperConfig 上下文与 portal）
jest.mock('../../../../../../../components/Modal', () => {
  const MockModal = (props: {
    open?: boolean;
    title?: ReactNode;
    footer?: ReactNode;
    children?: ReactNode;
  }) =>
    props.open ? (
      <div data-testid="modal">
        <div>{props.title}</div>
        {props.children}
        <div>{props.footer}</div>
      </div>
    ) : null;
  return { Modal: MockModal };
});

// info 渲染辅助（terminals 传空避免 Select 渲染复杂度）
function renderLaunchDialog(props: Partial<LaunchDialogProps> = {}) {
  return render(
    <LaunchDialog
      open={false}
      onClose={jest.fn()}
      toolName="my-cli"
      directory="/work"
      terminals={[]}
      onSelectFolder={jest.fn()}
      onSelectTerminal={jest.fn()}
      onLaunch={jest.fn()}
      launching={false}
      {...props}
    />,
  );
}

describe('LaunchDialog 启动对话框（自定义工具名）', () => {
  it('自定义工具名渲染标题「启动 my-cli」', () => {
    renderLaunchDialog({ open: true, toolName: 'my-cli' });
    expect(screen.getByText('启动 my-cli')).toBeInTheDocument();
  });

  it('未安装时启动按钮禁用 + 文案「未安装」，点击不触发 onLaunch', () => {
    const onLaunch = jest.fn();
    renderLaunchDialog({ open: true, installed: false, directory: '/work', onLaunch });
    const launchBtn = screen.getByRole('button', { name: /未安装/ });
    expect(launchBtn).toBeDisabled();
    fireEvent.click(launchBtn);
    expect(onLaunch).not.toHaveBeenCalled();
  });

  it('已安装 + 已选目录时可启动并触发 onLaunch', () => {
    const onLaunch = jest.fn();
    renderLaunchDialog({ open: true, directory: '/work', onLaunch });
    // info 「启动」为两汉字，antd 默认插入空格渲染为「启 动」
    const launchBtn = screen.getByRole('button', { name: /启\s*动/ });
    expect(launchBtn).toBeEnabled();
    fireEvent.click(launchBtn);
    expect(onLaunch).toHaveBeenCalled();
  });

  it('不再渲染启动参数输入（启动副指令已迁移至配置页 providerConfig.parameters）', () => {
    renderLaunchDialog({ open: true });
    expect(screen.queryByPlaceholderText('例如：--auto')).not.toBeInTheDocument();
  });
});
