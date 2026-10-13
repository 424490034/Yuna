/**
 * userThemeConfig 单测 — 主题上下文跟随外壳生效配色：
 * 初始主题派生自 data-color-scheme，属性运行时变化经 MutationObserver 同步
 */
import React from 'react';
import { render, renderHook, act } from '@testing-library/react';
import { UserThemeProvider, useUserThemeContext } from '../userThemeConfig';

/** 读取上下文当前值的探针 Hook */
function useProbe() {
  return useUserThemeContext();
}

/** 包裹 Provider 渲染探针 */
function renderProbe() {
  return renderHook(() => useProbe(), { wrapper: UserThemeProvider });
}

beforeEach(() => {
  document.documentElement.removeAttribute('data-color-scheme');
});

afterEach(() => {
  document.documentElement.removeAttribute('data-color-scheme');
});

describe('UserThemeProvider', () => {
  it('属性缺失时默认浅色主题', () => {
    const { result } = renderProbe();
    expect(result.current.themeClassName).toBe('theme-white');
  });

  it('挂载时外壳为深色则初始主题为深色', () => {
    document.documentElement.setAttribute('data-color-scheme', 'dark');
    const { result } = renderProbe();
    expect(result.current.themeClassName).toBe('theme-dark');
  });

  it('运行时浅切深跟随外壳属性变化', async () => {
    const { result } = renderProbe();
    expect(result.current.themeClassName).toBe('theme-white');
    await act(async () => {
      document.documentElement.setAttribute('data-color-scheme', 'dark');
    });
    expect(result.current.themeClassName).toBe('theme-dark');
  });

  it('运行时深切浅跟随外壳属性变化', async () => {
    document.documentElement.setAttribute('data-color-scheme', 'dark');
    const { result } = renderProbe();
    expect(result.current.themeClassName).toBe('theme-dark');
    await act(async () => {
      document.documentElement.setAttribute('data-color-scheme', 'light');
    });
    expect(result.current.themeClassName).toBe('theme-white');
  });

  it('updateTheme 手动切换主题（保留 API 语义）', () => {
    const { result } = renderProbe();
    expect(result.current.theme).toBe('white');
    act(() => {
      result.current.updateTheme();
    });
    expect(result.current.theme).toBe('dark');
  });

  it('Provider 外读取上下文得到初始配置', () => {
    render(<div />);
    const probe = renderHook(() => useProbe());
    expect(probe.result.current.themeClassName).toBe('theme-white');
  });
});
