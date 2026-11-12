import { sanitizeRestartSettings } from '../restartSettings';

describe('sanitizeRestartSettings', () => {
  it('只保留允许的端口配置', () => {
    expect(
      sanitizeRestartSettings({
        'rpc-listen-port': '16800',
        'listen-port': 21301,
        'rpc-secret': 'should-not-pass',
      }),
    ).toEqual({
      'rpc-listen-port': 16800,
      'listen-port': 21301,
    });
  });

  it('拒绝非法端口', () => {
    expect(() =>
      sanitizeRestartSettings({ 'rpc-listen-port': '70000' }),
    ).toThrow();
    expect(() =>
      sanitizeRestartSettings({ 'rpc-listen-port': 'abc' }),
    ).toThrow();
  });
});
