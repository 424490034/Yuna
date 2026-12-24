/**
 * IDE 主题同步纯函数测试。
 */
import { resolveIdeColorScheme } from '../hooks/useIdeThemeSync';

describe('resolveIdeColorScheme', () => {
  it('显式亮色/暗色直接生效', () => {
    expect(resolveIdeColorScheme({ colorMode: 'light' }, true)).toEqual({
      colorMode: 'light',
      effectiveScheme: 'light',
    });
    expect(resolveIdeColorScheme({ colorMode: 'dark' }, false)).toEqual({
      colorMode: 'dark',
      effectiveScheme: 'dark',
    });
  });

  it('system 模式跟随系统深浅偏好', () => {
    expect(resolveIdeColorScheme({ colorMode: 'system' }, true).effectiveScheme).toBe('dark');
    expect(resolveIdeColorScheme({ colorMode: 'system' }, false).effectiveScheme).toBe('light');
  });

  it('缺省或非法值回落 system', () => {
    expect(resolveIdeColorScheme(undefined, false)).toEqual({
      colorMode: 'system',
      effectiveScheme: 'light',
    });
    expect(resolveIdeColorScheme({ colorMode: 'weird' }, true).colorMode).toBe('system');
  });
});
