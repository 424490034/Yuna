import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { t } from '../../../../../i18n';
import { StatusBarView } from '../index';
import type { StatusBarSources } from '../types';

/**
 * 创建状态栏数据源
 * @param overrides 覆盖字段
 * @returns 数据源
 */
const createSources = (
  overrides: Partial<StatusBarSources> = {},
): StatusBarSources => ({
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
  ...overrides,
});

describe('StatusBarView 徽标交互', () => {
  it('限速徽标点击后请求打开限速控制', () => {
    const onOpenSpeedLimit = jest.fn();
    render(
      <StatusBarView
        sources={createSources()}
        compact={false}
        onOpenSpeedLimit={onOpenSpeedLimit}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: t('Open speed limit controls') }),
    );

    expect(onOpenSpeedLimit).toHaveBeenCalledTimes(1);
  });

  it('引擎徽标点击后请求打开引擎诊断', () => {
    const onOpenEngineDiagnostics = jest.fn();
    render(
      <StatusBarView
        sources={createSources()}
        compact={false}
        onOpenEngineDiagnostics={onOpenEngineDiagnostics}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: t('Open engine diagnostics') }),
    );

    expect(onOpenEngineDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('徽标可通过回车与空格激活', () => {
    const onOpenEngineDiagnostics = jest.fn();
    render(
      <StatusBarView
        sources={createSources()}
        compact={false}
        onOpenEngineDiagnostics={onOpenEngineDiagnostics}
      />,
    );

    const button = screen.getByRole('button', {
      name: t('Open engine diagnostics'),
    });
    button.focus();
    expect(button).toHaveFocus();

    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.keyDown(button, { key: ' ' });

    expect(onOpenEngineDiagnostics).toHaveBeenCalledTimes(2);
  });

  it('引擎离线与异常状态仍可打开诊断', () => {
    const onOpenEngineDiagnostics = jest.fn();
    const { rerender } = render(
      <StatusBarView
        sources={createSources({
          engine: 'offline',
          engineDetail: {
            online: false,
            isRunning: false,
            rpcReady: false,
            version: '',
            port: 0,
            reason: 'engine stopped',
          },
        })}
        compact={false}
        onOpenEngineDiagnostics={onOpenEngineDiagnostics}
      />,
    );

    expect(screen.getByText('引擎 离线')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: t('Open engine diagnostics') }),
    );
    expect(onOpenEngineDiagnostics).toHaveBeenCalledTimes(1);

    rerender(
      <StatusBarView
        sources={createSources({
          engine: 'error',
          engineDetail: {
            online: false,
            isRunning: true,
            rpcReady: false,
            version: '',
            port: 0,
            reason: 'rpc handshake failed',
          },
        })}
        compact={false}
        onOpenEngineDiagnostics={onOpenEngineDiagnostics}
      />,
    );

    expect(screen.getByText('引擎 异常')).toBeInTheDocument();
    fireEvent.keyDown(
      screen.getByRole('button', { name: t('Open engine diagnostics') }),
      { key: 'Enter' },
    );
    expect(onOpenEngineDiagnostics).toHaveBeenCalledTimes(2);
  });

  it('未提供回调时徽标保持只读语义', () => {
    render(<StatusBarView sources={createSources()} compact={false} />);

    expect(
      screen.queryByRole('button', { name: t('Open engine diagnostics') }),
    ).toBeNull();
    expect(screen.getByText('引擎 就绪')).toBeInTheDocument();
  });
});
