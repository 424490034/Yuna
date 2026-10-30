/**
 * useYunaFeatureWorkspace 测试：URL 注入映射优先，缺失时回退 RPC 解析。
 */

import { renderHook, waitFor } from '@testing-library/react';
import { useYunaFeatureWorkspace } from '../useYunaFeatureWorkspace';

/** 注入 URL 参数 */
function setSearch(search: string): void {
  window.history.replaceState({}, '', `/${search}`);
}

/** 清理全局壳 */
function clearShell(): void {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
}

afterEach(() => {
  clearShell();
  setSearch('');
});

describe('useYunaFeatureWorkspace', () => {
  it('优先读取 URL 注入的固定工作区映射', async () => {
    const payload = {
      root: 'C:/Users/u/yuna-ai',
      features: {
        edge: 'C:/Users/u/yuna-ai/edge',
        terminal: 'C:/Users/u/yuna-ai/terminal',
        'terminal-integration': 'C:/Users/u/yuna-ai/terminal-integration',
        wallpaper: 'C:/Users/u/yuna-ai/wallpaper',
      },
      legacy: 'C:/Users/u/yuna-ai/legacy',
    };
    setSearch(`?yunaAiWorkspaces=${encodeURIComponent(JSON.stringify(payload))}`);

    const { result } = renderHook(() => useYunaFeatureWorkspace('edge'));

    expect(result.current).toBe('C:/Users/u/yuna-ai/edge');
  });

  it('URL 缺失时经 RPC 解析并写入状态', async () => {
    setSearch('');
    const invoke = jest.fn(async () => ({
      ok: true,
      path: 'C:/Users/u/yuna-ai/terminal',
    }));
    (window as unknown as { yunaShell: unknown }).yunaShell = { invoke };

    const { result } = renderHook(() => useYunaFeatureWorkspace('terminal'));

    await waitFor(() => expect(result.current).toBe('C:/Users/u/yuna-ai/terminal'));
    expect(invoke).toHaveBeenCalledWith('workspace:resolveFeatureRoot', 'terminal');
  });

  it('RPC 失败时保持 undefined，不伪造路径', async () => {
    setSearch('');
    const invoke = jest.fn(async () => {
      throw new Error('rpc-down');
    });
    (window as unknown as { yunaShell: unknown }).yunaShell = { invoke };

    const { result } = renderHook(() => useYunaFeatureWorkspace('wallpaper'));

    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(result.current).toBeUndefined();
  });
});
