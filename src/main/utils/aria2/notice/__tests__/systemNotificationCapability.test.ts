import {
  resolveSystemNotificationCapability,
  type SystemNotificationCapabilityProbeDeps,
} from '../systemNotificationCapability';

/** 构造探测依赖 */
const makeDeps = (
  overrides: Partial<SystemNotificationCapabilityProbeDeps> = {},
): SystemNotificationCapabilityProbeDeps => ({
  platform: 'win32',
  isSupported: () => true,
  readMacAuthorization: () => null,
  now: () => 1000,
  ...overrides,
});

describe('系统通知能力探测', () => {
  it('不支持通知时授权状态为 unsupported', () => {
    const status = resolveSystemNotificationCapability(
      makeDeps({ isSupported: () => false }),
    );
    expect(status).toEqual({
      supported: false,
      platform: 'win32',
      authorization: 'unsupported',
      authorizationSource: 'unsupported',
      checkedAt: 1000,
    });
  });

  it('Windows 支持通知但授权状态未知', () => {
    const status = resolveSystemNotificationCapability(makeDeps());
    expect(status.supported).toBe(true);
    expect(status.authorization).toBe('unknown');
    expect(status.authorizationSource).toBe('platform-unknown');
  });

  it('macOS 读取到授权状态时展示真实结果', () => {
    const status = resolveSystemNotificationCapability(
      makeDeps({
        platform: 'darwin',
        readMacAuthorization: () => 'authorized',
      }),
    );
    expect(status.authorization).toBe('authorized');
    expect(status.authorizationSource).toBe('macos-settings');
  });

  it('macOS 拒绝授权时展示 denied', () => {
    const status = resolveSystemNotificationCapability(
      makeDeps({
        platform: 'darwin',
        readMacAuthorization: () => 'denied',
      }),
    );
    expect(status.authorization).toBe('denied');
  });

  it('macOS 未暴露授权接口时降级为未知', () => {
    const status = resolveSystemNotificationCapability(
      makeDeps({ platform: 'darwin' }),
    );
    expect(status.authorization).toBe('unknown');
  });

  it('macOS 返回未识别状态时降级为未知', () => {
    const status = resolveSystemNotificationCapability(
      makeDeps({
        platform: 'darwin',
        readMacAuthorization: () => 'unexpected',
      }),
    );
    expect(status.authorization).toBe('unknown');
  });
});
