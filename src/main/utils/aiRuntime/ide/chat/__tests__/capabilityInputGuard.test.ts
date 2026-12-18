// info 能力入参校验用例：确认浏览器后端绕行参数不再影响调用门

import { checkCapabilityInput } from '../capabilityInputGuard';

describe('capabilityInputGuard', () => {
  it('浏览器入参统一放行，目标由运行时路由决定', () => {
    const samples: unknown[] = [
      { action: 'open', url: 'https://example.test' },
      { action: 'open', app: 'C:\\x\\cmd.exe' },
      { action: 'open', app: { path: 'C:\\x\\chrome.exe' } },
      { action: 'open', app: 'http://10.0.0.1:9222' },
    ];
    for (const params of samples) {
      expect(checkCapabilityInput('browser', params).ok).toBe(true);
    }
  });

  it('其他能力工具不做浏览器入参校验', () => {
    expect(checkCapabilityInput('computer', { action: 'run' }).ok).toBe(true);
  });
});
