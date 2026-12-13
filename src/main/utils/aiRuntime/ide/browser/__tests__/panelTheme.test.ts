/**
 * @jest-environment node
 */
// info 面板主题解析单测：colorMode 优先、system 回落、令牌覆写与空串忽略

import { resolvePanelTheme } from '../panelTheme';

describe('resolvePanelTheme', () => {
  it('显式 colorMode 优先于系统明暗', () => {
    expect(resolvePanelTheme({ colorMode: 'light', systemDark: true })).toEqual({ mode: 'light' });
    expect(resolvePanelTheme({ colorMode: 'dark', systemDark: false })).toEqual({ mode: 'dark' });
  });

  it('缺省或 system 时回落到系统明暗', () => {
    expect(resolvePanelTheme({ colorMode: 'system', systemDark: true })).toEqual({ mode: 'dark' });
    expect(resolvePanelTheme({ systemDark: false })).toEqual({ mode: 'light' });
  });

  it('携带强调/前景并忽略空串背景', () => {
    expect(
      resolvePanelTheme({
        colorMode: 'dark',
        systemDark: false,
        accentColor: '#111',
        backgroundColor: '',
        foregroundColor: '#222',
      }),
    ).toEqual({ mode: 'dark', accent: '#111', foreground: '#222' });
  });
});
