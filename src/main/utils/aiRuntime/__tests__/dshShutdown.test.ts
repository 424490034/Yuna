/** @jest-environment node */
// info DSH 退出收敛编排单测：两步互相隔离、顺序固定、插件卸载有超时护栏

jest.mock('../codeCli/deepSeekHarness/service', () => ({
  stopDeepSeekHarness: jest.fn(),
}));
jest.mock('../ide/plugins/cordis/cordisRuntime', () => ({
  disposeCordisRuntime: jest.fn(),
}));

import { stopDeepSeekHarness } from '../codeCli/deepSeekHarness/service';
import { disposeCordisRuntime } from '../ide/plugins/cordis/cordisRuntime';
import {
  DSH_RUNTIME_DISPOSE_TIMEOUT_MS,
  DSH_SERVICE_STOP_TIMEOUT_MS,
  shutdownDshRuntime,
} from '../dshShutdown';

const mockedStop = jest.mocked(stopDeepSeekHarness);
const mockedDispose = jest.mocked(disposeCordisRuntime);

beforeEach(() => {
  mockedStop.mockReset();
  mockedDispose.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('shutdownDshRuntime', () => {
  it('先停止托管服务，再卸载插件运行时', async () => {
    const order: string[] = [];
    mockedStop.mockImplementation(async () => {
      order.push('stop');
    });
    mockedDispose.mockImplementation(async () => {
      order.push('dispose');
    });

    await shutdownDshRuntime();

    expect(order).toEqual(['stop', 'dispose']);
  });

  it('停止托管服务失败不阻断插件运行时卸载', async () => {
    mockedStop.mockRejectedValue(new Error('stop failed'));
    mockedDispose.mockResolvedValue(undefined);

    await expect(shutdownDshRuntime()).resolves.toBeUndefined();

    expect(mockedDispose).toHaveBeenCalledTimes(1);
  });

  it('插件运行时卸载失败仍正常返回', async () => {
    mockedStop.mockResolvedValue(undefined);
    mockedDispose.mockRejectedValue(new Error('dispose failed'));

    await expect(shutdownDshRuntime()).resolves.toBeUndefined();
  });

  it('插件运行时卸载卡住时按上限放行退出', async () => {
    jest.useFakeTimers();
    mockedStop.mockResolvedValue(undefined);
    mockedDispose.mockImplementation(() => new Promise<void>(() => undefined));

    const pending = shutdownDshRuntime();
    await jest.advanceTimersByTimeAsync(DSH_RUNTIME_DISPOSE_TIMEOUT_MS);

    await expect(pending).resolves.toBeUndefined();
    expect(mockedDispose).toHaveBeenCalledTimes(1);
  });

  it('托管服务停止卡住时按上限放行并继续卸载插件运行时', async () => {
    jest.useFakeTimers();
    mockedStop.mockImplementation(() => new Promise<void>(() => undefined));
    mockedDispose.mockResolvedValue(undefined);

    const pending = shutdownDshRuntime();
    await jest.advanceTimersByTimeAsync(DSH_SERVICE_STOP_TIMEOUT_MS);

    await expect(pending).resolves.toBeUndefined();
    expect(mockedDispose).toHaveBeenCalledTimes(1);
  });

  it('卸载超时后原任务稍后拒绝不影响已返回的退出流程', async () => {
    jest.useFakeTimers();
    mockedStop.mockResolvedValue(undefined);
    let rejectDispose!: (error: Error) => void;
    mockedDispose.mockImplementation(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectDispose = reject;
        }),
    );

    const pending = shutdownDshRuntime();
    await jest.advanceTimersByTimeAsync(DSH_RUNTIME_DISPOSE_TIMEOUT_MS);
    await expect(pending).resolves.toBeUndefined();

    rejectDispose(new Error('late failure'));
    await Promise.resolve();
  });
});
