import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { t } from '../../../../../i18n';
import { StatusBarView } from '../index';
import { SpeedLimitBadge } from '../SpeedLimitBadge';
import type { SpeedLimitControl, StatusBarSources } from '../types';

/** 徽标基础属性 */
const baseProps = {
  downloadLimit: 1_048_576,
  uploadLimit: 0,
  mode: 'off' as const,
  pendingMode: null,
  error: null,
};

/** 状态栏数据源 */
const sources: StatusBarSources = {
  downloadLimit: 1_048_576,
  uploadLimit: 0,
  downloadSpeed: 2_097_152,
  uploadSpeed: 1_048_576,
  engine: 'ready',
  engineDetail: {
    online: true,
    isRunning: true,
    rpcReady: true,
    version: '1.37.0',
    port: 6800,
    pid: 100,
    reason: '',
  },
  nat: 'mapped',
};

/**
 * 打开限速档位菜单
 * @returns 触发器元素
 */
const openMenu = (): HTMLElement => {
  const trigger = screen.getByRole('button', {
    name: t('Open speed limit controls'),
  });
  fireEvent.click(trigger);
  return trigger;
};

describe('SpeedLimitBadge 档位菜单', () => {
  it('点击后打开三档菜单并标记当前档位', async () => {
    render(<SpeedLimitBadge {...baseProps} onSelectMode={jest.fn()} />);

    const trigger = openMenu();

    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const regular = await screen.findByRole('menuitem', {
      name: new RegExp(t('Regular')),
    });
    expect(
      screen.getByRole('menuitem', { name: new RegExp(t('Low speed')) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: new RegExp(t('Auto')) }),
    ).toBeInTheDocument();
    expect(regular).toHaveTextContent(t('Currently active'));
  });

  it('选择档位调用切换方法并关闭菜单', async () => {
    const onSelectMode = jest.fn();
    render(
      <SpeedLimitBadge {...baseProps} onSelectMode={onSelectMode} />,
    );

    openMenu();
    fireEvent.click(
      await screen.findByRole('menuitem', {
        name: new RegExp(t('Low speed')),
      }),
    );

    expect(onSelectMode).toHaveBeenCalledWith('on');
    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it('pending 时展示 loading 并禁用全部档位', async () => {
    render(
      <SpeedLimitBadge
        {...baseProps}
        pendingMode="on"
        onSelectMode={jest.fn()}
      />,
    );

    const trigger = screen.getByRole('button', {
      name: t('Open speed limit controls'),
    });
    expect(trigger).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByLabelText(t('Loading'))).toBeInTheDocument();

    openMenu();

    const items = await screen.findAllByRole('menuitem');
    expect(items).toHaveLength(3);
    items.forEach((item) => {
      expect(item).toHaveAttribute('aria-disabled', 'true');
    });
  });

  it('切换失败时在菜单中展示错误', async () => {
    render(
      <SpeedLimitBadge
        {...baseProps}
        error="turtle-failed"
        onSelectMode={jest.fn()}
      />,
    );

    openMenu();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('turtle-failed');
  });

  it('回车可打开档位菜单', async () => {
    render(<SpeedLimitBadge {...baseProps} onSelectMode={jest.fn()} />);

    const trigger = screen.getByRole('button', {
      name: t('Open speed limit controls'),
    });
    fireEvent.keyDown(trigger, { key: 'Enter' });

    expect(
      await screen.findByRole('menuitem', {
        name: new RegExp(t('Regular')),
      }),
    ).toBeInTheDocument();
  });

  it('菜单项可用回车选择', async () => {
    const onSelectMode = jest.fn();
    render(
      <SpeedLimitBadge {...baseProps} onSelectMode={onSelectMode} />,
    );

    openMenu();
    const auto = await screen.findByRole('menuitem', {
      name: new RegExp(t('Auto')),
    });
    auto.focus();
    fireEvent.keyDown(auto, { key: 'Enter' });

    expect(onSelectMode).toHaveBeenCalledWith('auto');
  });

  it('切换后徽标展示当前档位', () => {
    const { rerender } = render(
      <SpeedLimitBadge {...baseProps} onSelectMode={jest.fn()} />,
    );
    expect(screen.queryByText(t('Low speed'))).toBeNull();

    rerender(
      <SpeedLimitBadge
        {...baseProps}
        mode="on"
        onSelectMode={jest.fn()}
      />,
    );

    const trigger = screen.getByRole('button', {
      name: t('Open speed limit controls'),
    });
    expect(trigger).toHaveTextContent(t('Low speed'));
  });
});

describe('状态栏折叠 Popover 中的限速徽标', () => {
  it('紧凑布局下仍可打开档位菜单并切换', async () => {
    const onSelectMode = jest.fn();
    const speedLimit: SpeedLimitControl = {
      mode: 'off',
      pendingMode: null,
      error: null,
      downloadLimit: 1_048_576,
      uploadLimit: 0,
      onSelectMode,
    };

    render(
      <StatusBarView
        sources={sources}
        compact
        speedLimit={speedLimit}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: t('Download status details') }),
    );
    expect(await screen.findByText(t('Download limit'))).toBeInTheDocument();

    openMenu();
    fireEvent.click(
      await screen.findByRole('menuitem', {
        name: new RegExp(t('Auto')),
      }),
    );

    expect(onSelectMode).toHaveBeenCalledWith('auto');
  });
});
