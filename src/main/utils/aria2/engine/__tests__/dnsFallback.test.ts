import {
  DnsFallbackController,
  isDnsContactFailure,
} from '../dnsFallback';

describe('isDnsContactFailure', () => {
  it('仅匹配解析器传输失败', () => {
    expect(isDnsContactFailure('Could not contact DNS servers')).toBe(true);
    expect(
      isDnsContactFailure('Timeout while contacting DNS servers'),
    ).toBe(true);
    expect(isDnsContactFailure('No DNS servers were configured')).toBe(true);
    expect(isDnsContactFailure('Name or service not known')).toBe(false);
    expect(isDnsContactFailure('')).toBe(false);
    expect(isDnsContactFailure(undefined)).toBe(false);
  });
});

describe('DnsFallbackController', () => {
  it('首次 DNS 传输失败切换到系统解析器', async () => {
    const applyAsyncDns = jest.fn(async () => undefined);
    const recordEvent = jest.fn();
    const controller = new DnsFallbackController({
      getAsyncDns: () => true,
      applyAsyncDns,
      recordEvent,
    });

    await expect(
      controller.handleTaskError({
        gid: 'gid-1',
        name: 'demo',
        errorMessage: 'Could not contact DNS servers',
      }),
    ).resolves.toBe('applied');
    expect(applyAsyncDns).toHaveBeenCalledWith(false);
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(recordEvent.mock.calls[0][0].sourceKey).toBe('dns-fallback:gid-1');
  });

  it('同一任务不重复处理且回退只执行一次', async () => {
    const applyAsyncDns = jest.fn(async () => undefined);
    const recordEvent = jest.fn();
    const controller = new DnsFallbackController({
      getAsyncDns: () => true,
      applyAsyncDns,
      recordEvent,
    });

    await controller.handleTaskError({
      gid: 'gid-1',
      name: 'a',
      errorMessage: 'Could not contact DNS servers',
    });
    await controller.handleTaskError({
      gid: 'gid-1',
      name: 'a',
      errorMessage: 'Could not contact DNS servers',
    });
    await controller.handleTaskError({
      gid: 'gid-2',
      name: 'b',
      errorMessage: 'Timeout while contacting DNS servers',
    });

    expect(applyAsyncDns).toHaveBeenCalledTimes(1);
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });

  it('异步 DNS 已关闭或错误不匹配时跳过', async () => {
    const applyAsyncDns = jest.fn(async () => undefined);
    const disabled = new DnsFallbackController({
      getAsyncDns: () => false,
      applyAsyncDns,
      recordEvent: jest.fn(),
    });
    await expect(
      disabled.handleTaskError({
        gid: 'gid-1',
        name: 'a',
        errorMessage: 'Could not contact DNS servers',
      }),
    ).resolves.toBe('skipped');

    const enabled = new DnsFallbackController({
      getAsyncDns: () => true,
      applyAsyncDns,
      recordEvent: jest.fn(),
    });
    await expect(
      enabled.handleTaskError({
        gid: 'gid-2',
        name: 'b',
        errorMessage: 'HTTP 404',
      }),
    ).resolves.toBe('skipped');
    expect(applyAsyncDns).not.toHaveBeenCalled();
  });
});
