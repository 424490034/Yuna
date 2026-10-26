import {
  registerAccountScopedStateResetter,
  resetRegisteredAccountScopedState,
} from '../providerSessionStateCore';

describe('providerSessionStateCore 账号切换清理', () => {
  it('账号切换执行已注册清理并可注销', () => {
    let cleared = 0;
    const unregister = registerAccountScopedStateResetter('anthropic', () => {
      cleared += 1;
    });
    expect(resetRegisteredAccountScopedState('anthropic')).toBe(1);
    expect(cleared).toBe(1);

    unregister();
    expect(resetRegisteredAccountScopedState('anthropic')).toBe(0);
    expect(cleared).toBe(1);
  });
});
