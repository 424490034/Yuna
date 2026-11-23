import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { t } from '../../../../../i18n';
import { StatusBar } from '../index';
import { useStatusBarSources } from '../useStatusBarSources';
import { useSpeedLimit } from '../../../../Dashboard/hooks/useSpeedLimit';
import type { StatusBarSources } from '../types';

/** 切换档位 */
const mockSetMode = jest.fn();

jest.mock('../../../../Dashboard/hooks/useSpeedLimit', () => ({
  useSpeedLimit: jest.fn(),
}));

jest.mock('../../../../../../../apis/aria2/config', () => {
  const idle = () => Promise.resolve();
  return {
    useGetVersion: () => [
      { data: null, loading: false, error: null },
      idle,
    ],
    useGetSessionInfo: () => [
      { data: null, loading: false, error: null },
      idle,
    ],
    useGetEngineStatus: () => [
      { data: null, loading: false, error: null },
      idle,
    ],
    useRestartEngine: () => [
      { data: null, loading: false, error: null },
      idle,
    ],
    useForceShutdownEngine: () => [
      { data: null, loading: false, error: null },
      idle,
    ],
    useResetRpcPort: () => [
      { data: null, loading: false, error: null },
      idle,
    ],
  };
});

jest.mock('../../../../../../../apis/aria2/tracker', () => {
  const idle = () => Promise.resolve();
  return {
    useGetTrackerState: () => [
      { data: null, loading: false, error: null },
      idle,
    ],
  };
});

jest.mock('../useStatusBarSources');

/** 数据源 Hook 模拟 */
const mockedUseStatusBarSources =
  useStatusBarSources as jest.MockedFunction<typeof useStatusBarSources>;

/** 限速 Hook 模拟 */
const mockedUseSpeedLimit = useSpeedLimit as jest.MockedFunction<
  typeof useSpeedLimit
>;

/**
 * 创建状态栏数据源
 * @returns 数据源
 */
const createSources = (): StatusBarSources => ({
  downloadLimit: 1_048_576,
  uploadLimit: 0,
  downloadSpeed: 2_097_152,
  uploadSpeed: 1_048_576,
  engine: 'offline',
  engineDetail: {
    online: false,
    isRunning: false,
    rpcReady: false,
    version: '',
    port: 0,
    reason: 'engine offline reason',
  },
  nat: 'mapped',
});

describe('StatusBar 徽标动作', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSetMode.mockResolvedValue(undefined);
    mockedUseStatusBarSources.mockReturnValue(createSources());
    mockedUseSpeedLimit.mockReturnValue({
      limited: false,
      toggle: jest.fn(),
      setMode: mockSetMode,
      turtle: 'off',
      reason: 'none',
      downloadLimit: 0,
      uploadLimit: 0,
      ready: true,
      loading: false,
      pendingMode: null,
      error: null,
    });
  });

  it('限速徽标打开档位菜单并切换档位', async () => {
    render(<StatusBar />);

    fireEvent.click(
      screen.getByRole('button', { name: t('Open speed limit controls') }),
    );

    const lowSpeed = await screen.findByRole('menuitem', {
      name: new RegExp(t('Low speed')),
    });
    expect(lowSpeed).toBeInTheDocument();

    fireEvent.click(lowSpeed);

    expect(mockSetMode).toHaveBeenCalledWith('on');
  });

  it('引擎徽标打开复用的诊断对话框', async () => {
    render(<StatusBar />);

    fireEvent.click(
      screen.getByRole('button', { name: t('Open engine diagnostics') }),
    );

    expect(
      await screen.findByText(t('Engine diagnostics')),
    ).toBeInTheDocument();
    expect(screen.getByText('engine offline reason')).toBeInTheDocument();
    expect(screen.getByText(t('Engine online'))).toBeInTheDocument();
  });
});
