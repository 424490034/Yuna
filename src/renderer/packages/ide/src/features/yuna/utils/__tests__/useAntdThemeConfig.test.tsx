/** antd 主题节流 Hook：首帧同步、终态保留与重复更新抑制测试 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { useAntdThemeConfig } from '../useAntdThemeConfig';

/** 深色配色下的 antd 底色回退值 */
const DARK_BG = '#11171c';
/** 浅色配色下的 antd 底色回退值 */
const LIGHT_BG = '#e8edf5';

/** 清理根节点主题属性，避免测试间互相污染 */
function resetRootThemeAttributes(): void {
  const root = document.documentElement;
  root.removeAttribute('data-color-scheme');
  root.removeAttribute('data-ui-style');
  root.removeAttribute('class');
  root.removeAttribute('style');
}

/** 等待节流窗口与 MutationObserver 回调完成 */
function waitForThrottle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 150));
}

describe('useAntdThemeConfig', () => {
  beforeEach(() => {
    resetRootThemeAttributes();
  });

  afterEach(() => {
    resetRootThemeAttributes();
  });

  it('首帧同步返回主题配置，无需等待观察器', () => {
    document.documentElement.setAttribute('data-color-scheme', 'dark');
    const { result } = renderHook(() => useAntdThemeConfig());
    expect(result.current.token?.colorBgBase).toBe(DARK_BG);
  });

  it('节流跟随主题变化并保留最终状态', async () => {
    document.documentElement.setAttribute('data-color-scheme', 'dark');
    const { result } = renderHook(() => useAntdThemeConfig());
    expect(result.current.token?.colorBgBase).toBe(DARK_BG);

    act(() => {
      document.documentElement.setAttribute('data-color-scheme', 'light');
      document.documentElement.setAttribute('data-color-scheme', 'dark');
      document.documentElement.setAttribute('data-color-scheme', 'light');
    });

    await waitFor(() => {
      expect(result.current.token?.colorBgBase).toBe(LIGHT_BG);
    });
  });

  it('相同主题重复写入不触发重复配置更新', async () => {
    document.documentElement.setAttribute('data-color-scheme', 'dark');
    const { result } = renderHook(() => useAntdThemeConfig());
    await act(async () => {
      await waitForThrottle();
    });
    const before = result.current;

    act(() => {
      document.documentElement.setAttribute('data-color-scheme', 'dark');
      document.documentElement.style.setProperty('--void-ui-font-size-px', '14px');
    });
    await act(async () => {
      await waitForThrottle();
    });

    expect(result.current).toBe(before);
  });
});
