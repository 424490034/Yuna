/**
 * @jest-environment node
 */
// info 插件安装守卫纯逻辑：名称/路径穿越校验与安装失败原因映射
import {
  assertSafePluginName,
  describePluginInstallError,
  resolvePluginInstallError,
  validatePluginName,
} from '../pluginInstallGuardCore';

describe('validatePluginName', () => {
  test('接受常规名与带作用域的插件名', () => {
    expect(validatePluginName('demo')).toEqual({ ok: true, name: 'demo' });
    expect(validatePluginName(' @scope/plugin ')).toEqual({ ok: true, name: '@scope/plugin' });
  });

  // info 危险名称与期望错误码（覆盖空值、穿越、绝对路径、盘符、NUL）
  const dangerousNames: Array<[unknown, string]> = [
    ['', 'plugin-name-required'],
    ['   ', 'plugin-name-required'],
    [undefined, 'plugin-name-required'],
    ['..', 'plugin-name-traversal'],
    ['../evil', 'plugin-name-traversal'],
    ['a/../../evil', 'plugin-name-traversal'],
    ['..\\evil', 'plugin-name-traversal'],
    ['/etc/passwd', 'plugin-name-absolute'],
    ['C:\\plugins\\evil', 'plugin-name-absolute'],
    ['C:evil', 'plugin-name-absolute'],
    ['\\\\server\\share', 'plugin-name-absolute'],
    ['bad\0name', 'plugin-name-invalid'],
    ['bad\u001fname', 'plugin-name-invalid'],
  ];

  test.each(dangerousNames)('拒绝危险名称 %p', (input, error) => {
    expect(validatePluginName(input)).toEqual({ ok: false, error });
  });
});

describe('assertSafePluginName', () => {
  test('合法名称返回去掉首尾空白的名字', () => {
    expect(assertSafePluginName('  demo  ')).toBe('demo');
  });

  test('非法名称抛出可识别错误码', () => {
    expect(() => assertSafePluginName('../escape')).toThrow('plugin-name-traversal');
    expect(() => assertSafePluginName('C:\\evil')).toThrow('plugin-name-absolute');
  });
});

describe('插件安装失败原因映射', () => {
  test('已知错误码映射为可读原因', () => {
    expect(describePluginInstallError(new Error('plugin-integrity-failed'))).toBe(
      '插件完整性校验失败，旧版本已保留',
    );
    expect(describePluginInstallError(new Error('install-cancelled'))).toBe('安装已取消，旧版本已保留');
    expect(describePluginInstallError(new Error('plugin-signature-untrusted'))).toBe(
      '来源签名未受信任，旧版本已保留',
    );
  });

  test('未知错误保留原始消息', () => {
    expect(describePluginInstallError(new Error('network-down'))).toBe('network-down');
    expect(resolvePluginInstallError('plain-error')).toEqual({
      message: 'plain-error',
      reason: 'plain-error',
    });
  });
});
