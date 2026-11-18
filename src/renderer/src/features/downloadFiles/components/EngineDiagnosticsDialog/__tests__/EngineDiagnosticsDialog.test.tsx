import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { t } from '../../../i18n';
import { EngineDiagnosticsDialog } from '../index';
import type { EngineDiagnosticsSnapshot } from '../index';

jest.mock('../../../../../apis/aria2/config', () => {
  const pending = () => new Promise(() => {});
  const fetchVersion = jest.fn(pending);
  const fetchSession = jest.fn(pending);
  const fetchStatus = jest.fn(pending);
  const restartEngine = jest.fn();
  const forceShutdownEngine = jest.fn();
  const resetRpcPort = jest.fn();
  return {
    __mock: {
      fetchVersion,
      fetchSession,
      fetchStatus,
      restartEngine,
      forceShutdownEngine,
      resetRpcPort,
    },
    useGetVersion: () => [
      {
        data: { version: '1.37.0', enabledFeatures: ['BitTorrent'] },
        loading: false,
        error: null,
      },
      fetchVersion,
    ],
    useGetSessionInfo: () => [
      { data: { sessionId: 'session-abc' }, loading: false, error: null },
      fetchSession,
    ],
    useGetEngineStatus: () => [
      {
        data: null,
        loading: false,
        error: { message: 'engine probe failed' },
      },
      fetchStatus,
    ],
    useRestartEngine: () => [
      { data: null, loading: false, error: null },
      restartEngine,
    ],
    useForceShutdownEngine: () => [
      { data: null, loading: false, error: null },
      forceShutdownEngine,
    ],
    useResetRpcPort: () => [
      { data: null, loading: false, error: null },
      resetRpcPort,
    ],
  };
});

jest.mock('../../../../../apis/aria2/tracker', () => {
  const pending = () => new Promise(() => {});
  const fetchTracker = jest.fn(pending);
  return {
    __mock: { fetchTracker },
    useGetTrackerState: () => [
      {
        data: { phase: 'idle', trackerCount: 2, lastSyncAt: 0, error: '' },
        loading: false,
        error: null,
      },
      fetchTracker,
    ],
  };
});

/** 配置接口 mock 集合 */
interface Aria2ConfigMock {
  fetchVersion: jest.Mock;
  fetchSession: jest.Mock;
  fetchStatus: jest.Mock;
  restartEngine: jest.Mock;
  forceShutdownEngine: jest.Mock;
  resetRpcPort: jest.Mock;
}

/** Tracker 接口 mock 集合 */
interface TrackerMock {
  fetchTracker: jest.Mock;
}

const configModule = jest.requireMock('../../../../../apis/aria2/config') as {
  __mock: Aria2ConfigMock;
};
const trackerModule = jest.requireMock('../../../../../apis/aria2/tracker') as {
  __mock: TrackerMock;
};
const configMock = configModule.__mock;
const trackerMock = trackerModule.__mock;

/** 引擎离线快照 */
const offlineEngine: EngineDiagnosticsSnapshot = {
  online: false,
  isRunning: false,
  rpcReady: false,
  version: '',
  port: 0,
  reason: 'engine offline reason',
};

/** 引擎运行中快照 */
const runningEngine: EngineDiagnosticsSnapshot = {
  online: true,
  isRunning: true,
  rpcReady: true,
  version: '1.37.0',
  port: 16801,
};

/** 渲染诊断对话框 */
const renderDialog = (engine: EngineDiagnosticsSnapshot) =>
  render(<EngineDiagnosticsDialog open engine={engine} onClose={jest.fn()} />);

/** 确认按钮名称（antd 会在中文字符间插入空格） */
const confirmButtonName = /^(确\s*定|OK)$/;

/** 点击确认框确定按钮 */
const clickConfirm = () => {
  fireEvent.click(screen.getByRole('button', { name: confirmButtonName }));
};

describe('EngineDiagnosticsDialog', () => {
  /** 剪贴板写入 mock */
  const writeText = jest.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
  });

  it('展示引擎离线状态与请求错误反馈', async () => {
    renderDialog(offlineEngine);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'engine probe failed',
    );
    expect(screen.getByText(t('Engine online'))).toBeInTheDocument();
    expect(screen.getAllByText(t('No')).length).toBeGreaterThan(0);
    expect(screen.getByText('engine offline reason')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: t('Force stop engine') }),
    ).toBeDisabled();
  });

  it('刷新期间禁用刷新按钮', async () => {
    renderDialog(offlineEngine);

    const refreshButton = screen.getByRole('button', {
      name: t('Refresh'),
    });
    fireEvent.click(refreshButton);

    await waitFor(() => expect(refreshButton).toBeDisabled());
  });

  it('重启引擎需要确认后调用', async () => {
    configMock.restartEngine.mockResolvedValue({
      data: { pid: 1, port: 16801 },
    });
    renderDialog(runningEngine);

    fireEvent.click(
      screen.getByRole('button', { name: t('Restart download engine') }),
    );
    expect(configMock.restartEngine).not.toHaveBeenCalled();

    clickConfirm();

    await waitFor(() =>
      expect(configMock.restartEngine).toHaveBeenCalledTimes(1),
    );
  });

  it('强制停止引擎需要确认后调用', async () => {
    configMock.forceShutdownEngine.mockResolvedValue({ data: 'OK' });
    renderDialog(runningEngine);

    fireEvent.click(
      screen.getByRole('button', { name: t('Force stop engine') }),
    );
    expect(configMock.forceShutdownEngine).not.toHaveBeenCalled();

    clickConfirm();

    await waitFor(() =>
      expect(configMock.forceShutdownEngine).toHaveBeenCalledTimes(1),
    );
  });

  it('恢复默认 RPC 端口后刷新诊断', async () => {
    configMock.resetRpcPort.mockResolvedValue({
      data: { port: 16800, restarted: true },
    });
    renderDialog(runningEngine);

    fireEvent.click(
      screen.getByRole('button', {
        name: t('Restore default RPC port'),
      }),
    );
    clickConfirm();

    await waitFor(() =>
      expect(configMock.resetRpcPort).toHaveBeenCalledTimes(1),
    );
    await waitFor(() =>
      expect(configMock.fetchVersion).toHaveBeenCalledTimes(2),
    );
    expect(configMock.fetchSession).toHaveBeenCalledTimes(2);
    expect(configMock.fetchStatus).toHaveBeenCalledTimes(2);
    expect(trackerMock.fetchTracker).toHaveBeenCalledTimes(2);
  });

  it('复制诊断报告不包含敏感字段', async () => {
    renderDialog(runningEngine);

    fireEvent.click(
      screen.getByRole('button', { name: t('Copy diagnostics report') }),
    );

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const payload = String(writeText.mock.calls[0][0]);
    expect(payload).not.toMatch(/secret|token|password|credential/i);

    const report = JSON.parse(payload) as {
      engine: { online: boolean; port: number };
      session: { sessionId: string };
      tracker: { trackerCount: number };
    };
    expect(report.engine.online).toBe(true);
    expect(report.engine.port).toBe(16801);
    expect(report.session.sessionId).toBe('session-abc');
    expect(report.tracker.trackerCount).toBe(2);
  });

  it('动作执行期间禁用其他恢复按钮', async () => {
    configMock.restartEngine.mockImplementation(() => new Promise(() => {}));
    renderDialog(runningEngine);

    fireEvent.click(
      screen.getByRole('button', { name: t('Restart download engine') }),
    );
    clickConfirm();

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: t('Force stop engine') }),
      ).toBeDisabled(),
    );
    expect(
      screen.getByRole('button', { name: t('Restore default RPC port') }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: t('Copy diagnostics report') }),
    ).toBeDisabled();
  });
});
