/**
 * 桌面与 IDE 共用更新状态推送：宿主状态变化同时发送给 IDE 窗口和桌面主窗口。
 */
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => '/tmp'),
    getVersion: jest.fn(() => '0.0.7'),
  },
}));
jest.mock('../../../../openclaw/updater', () => ({ getAppUpdater: jest.fn() }));
jest.mock('../../../../openclaw/updater/updateVersionPromptCore', () => ({
  shouldPromptForUpdate: jest.fn(() => true),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
}));
jest.mock('../../../utils/ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(),
}));

import { getAppUpdater } from '../../../../openclaw/updater';
import { broadcastToYunaWindows } from '../../../../routerWin/ide/yunaAppWindow';
import { broadcastToAllWindows } from '../../../utils/ipcBroadcast';
import updateRpc from '../updateRpc';

/** 宿主更新器状态形状 */
type HostStatus = {
  status: string;
  error?: string;
  progress?: Record<string, unknown>;
};

describe('updateRpc 状态推送', () => {
  it('状态变化同时推送到 IDE 与桌面窗口，下载安装前校验宿主状态', async () => {
    const listeners = new Set<(status: HostStatus) => void>();
    const current: { status: HostStatus } = { status: { status: 'idle' } };
    const updater = {
      getStatus: jest.fn(() => current.status),
      getCurrentVersion: jest.fn(() => '0.0.7'),
      onStatusChanged: jest.fn((listener: (status: HostStatus) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }),
      downloadUpdate: jest.fn(async () => undefined),
      quitAndInstall: jest.fn(),
    };
    (getAppUpdater as jest.Mock).mockReturnValue(updater);

    const props = {
      requestBody: { body: { action: 'auto-update:get-status' } },
    } as unknown as Parameters<typeof updateRpc>[0];
    await updateRpc(props);
    expect(updater.onStatusChanged).toHaveBeenCalledTimes(1);

    current.status = { status: 'checking' };
    for (const listener of listeners) listener(current.status);

    expect(broadcastToYunaWindows).toHaveBeenCalledWith(
      'yuna-shell:autoUpdateStatusChanged',
      { state: 'checking' },
    );
    expect(broadcastToAllWindows).toHaveBeenCalledWith(
      null,
      'yuna-shell:autoUpdateStatusChanged',
      { state: 'checking' },
    );

    const yunaCalls = (broadcastToYunaWindows as jest.Mock).mock.calls.length;
    const allCalls = (broadcastToAllWindows as jest.Mock).mock.calls.length;
    for (const listener of listeners) listener(current.status);
    expect((broadcastToYunaWindows as jest.Mock).mock.calls.length).toBe(
      yunaCalls,
    );
    expect((broadcastToAllWindows as jest.Mock).mock.calls.length).toBe(
      allCalls,
    );

    current.status = {
      status: 'paused',
      progress: { percent: 40, bytesPerSecond: 0, total: 100, transferred: 40 },
    };
    for (const listener of listeners) listener(current.status);
    expect(broadcastToYunaWindows).toHaveBeenLastCalledWith(
      'yuna-shell:autoUpdateStatusChanged',
      {
        state: 'paused',
        progress: { percent: 40, bytesPerSecond: 0, total: 100, transferred: 40 },
      },
    );
    expect(broadcastToAllWindows).toHaveBeenLastCalledWith(
      null,
      'yuna-shell:autoUpdateStatusChanged',
      {
        state: 'paused',
        progress: { percent: 40, bytesPerSecond: 0, total: 100, transferred: 40 },
      },
    );

    const actionProps = (action: string) =>
      ({ requestBody: { body: { action } } }) as unknown as Parameters<
        typeof updateRpc
      >[0];

    expect(await updateRpc(actionProps('auto-update:download'))).toEqual({
      ok: false,
      error: 'update-not-ready',
    });
    expect(updater.downloadUpdate).not.toHaveBeenCalled();

    current.status = { status: 'available' };
    expect(await updateRpc(actionProps('auto-update:download'))).toEqual({
      ok: true,
    });
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(1);

    expect(await updateRpc(actionProps('auto-update:install'))).toEqual({
      ok: false,
      error: 'update-not-ready',
    });
    expect(updater.quitAndInstall).not.toHaveBeenCalled();

    current.status = { status: 'downloaded' };
    expect(await updateRpc(actionProps('auto-update:install'))).toEqual({
      ok: true,
    });
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1);
  });
});
