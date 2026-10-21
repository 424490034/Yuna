// src/renderer/src/features/ai/pages/CodeCli/components/VersionStatusCard/__tests__/index.test.tsx
// info VersionStatusCard 应用事实徽标与卸载阻断的契约测试
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CodeCli } from '../../../../../../../../../shared/types/codeCli';
import type { VersionStatus } from '../../../types';
import { VersionStatusCard } from '../index';

// info 基础已安装状态（无应用事实）
const installedStatus: VersionStatus = {
  installed: true,
  current: '1.2.3',
  latest: '1.2.3',
  canUpgrade: false,
  applicationFact: undefined,
};

// info 渲染辅助（提供 onRemove 以渲染卸载按钮）
function renderCard(status: VersionStatus, onRemove = jest.fn()) {
  return render(
    <VersionStatusCard toolId={CodeCli.CLAUDE_CODE} toolName="Claude Code" status={status} onRemove={onRemove} />,
  );
}

// info 自定义工具渲染辅助（canLaunch 固定开启以验证启动按钮可点）
function renderCustomCard(
  status: VersionStatus,
  extra?: { onInstall?: () => void; onLaunch?: () => void; onRemove?: () => void },
) {
  return render(
    <VersionStatusCard
      toolId="my-cli"
      toolName="my-cli"
      status={status}
      onInstall={extra?.onInstall}
      onLaunch={extra?.onLaunch}
      onRemove={extra?.onRemove}
      canLaunch
    />,
  );
}

describe('VersionStatusCard 应用事实徽标与卸载阻断', () => {
  it('uninstallBlockReason 存在时卸载按钮禁用 + 阻断说明', () => {
    renderCard({
      ...installedStatus,
      uninstallBlockReason: '存在依赖该工具的已安装工具，无法安全卸载：npm:x',
    });
    const removeBtn = screen.getByRole('button', { name: '卸载 Claude Code' });
    expect(removeBtn).toBeDisabled();
    expect(removeBtn).toHaveAttribute('title', '存在依赖该工具的已安装工具，无法安全卸载：npm:x');
  });

  it('latestUnknown 时渲染最新版本未知而不显示已是最新', () => {
    renderCard({
      ...installedStatus,
      latest: null,
      latestUnknown: true,
      canUpgrade: false,
    });
    expect(screen.getByText('最新版本未知')).toBeInTheDocument();
    expect(screen.queryByText('已是最新')).not.toBeInTheDocument();
  });

  it('最新版本已知且无需升级时显示已是最新', () => {
    renderCard({ ...installedStatus, latest: '1.2.3', latestUnknown: false, canUpgrade: false });
    expect(screen.getByText('已是最新')).toBeInTheDocument();
    expect(screen.queryByText('最新版本未知')).not.toBeInTheDocument();
  });

  it('broken 事实渲染安装异常徽标', () => {
    renderCard({ ...installedStatus, applicationFact: { status: 'broken' } });
    expect(screen.getByText('安装异常')).toBeInTheDocument();
  });

  it('applied/absent 事实不渲染徽标', () => {
    const { unmount } = renderCard({ ...installedStatus, applicationFact: { status: 'applied' } });
    expect(screen.queryByText('安装异常')).not.toBeInTheDocument();
    unmount();
    renderCard({ ...installedStatus, applicationFact: { status: 'absent' } });
    expect(screen.queryByText('安装异常')).not.toBeInTheDocument();
  });

  it('未安装自定义工具渲染安装按钮并触发 onInstall', () => {
    const onInstall = jest.fn();
    renderCustomCard(
      { installed: false, current: null, latest: '1.0.0', canUpgrade: false },
      { onInstall },
    );
    const installBtn = screen.getByRole('button', { name: /安装/ });
    expect(installBtn).toBeInTheDocument();
    fireEvent.click(installBtn);
    expect(onInstall).toHaveBeenCalled();
  });

  it('可升级时升级按钮携带 latest 目标版本触发 onUpgrade', () => {
    const onUpgrade = jest.fn();
    render(
      <VersionStatusCard
        toolId={CodeCli.CLAUDE_CODE}
        toolName="Claude Code"
        status={{ ...installedStatus, canUpgrade: true, latest: '2.0.0' }}
        onUpgrade={onUpgrade}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /升级/ }));
    expect(onUpgrade).toHaveBeenCalledWith('2.0.0');
  });

  it('已安装自定义工具渲染启动/卸载按钮 + toolIcon 兜底', () => {
    const onLaunch = jest.fn();
    const onRemove = jest.fn();
    renderCustomCard(
      { installed: true, current: '1.0.0', latest: '1.0.0', canUpgrade: false },
      { onLaunch, onRemove },
    );
    // info 工具名渲染（CLI_TOOLS 无 'my-cli' 条目时 ToolName 仍显示）
    expect(screen.getByText('my-cli')).toBeInTheDocument();
    // info 启动按钮可点击并触发 onLaunch
    const launchBtn = screen.getByRole('button', { name: /启动/ });
    expect(launchBtn).toBeEnabled();
    fireEvent.click(launchBtn);
    expect(onLaunch).toHaveBeenCalled();
    // info 卸载按钮 aria-label 使用自定义名
    const removeBtn = screen.getByRole('button', { name: '卸载 my-cli' });
    expect(removeBtn).toBeEnabled();
    // info toolIcon 兜底到 CUSTOM_TOOL_ICON（ToolOutlined，CLI_TOOLS 无 'my-cli' 条目）
    expect(document.querySelector('.anticon-tool')).toBeInTheDocument();
  });
});
