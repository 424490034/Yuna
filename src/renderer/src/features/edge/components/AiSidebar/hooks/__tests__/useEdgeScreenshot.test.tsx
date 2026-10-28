// info Edge 截图 Hook 测试：截图落盘、失败提示与标签切换清理
import { act, renderHook } from '@testing-library/react';
import type { EdgeWebViewRef } from '../../../EdgeWebView';
import { useEdgeScreenshot } from '../useEdgeScreenshot';

// info 落盘成功返回的虚拟路径
const SHOT = '.yuna/ide-attachments/1700000000000-abc123-shot.png';

// info 安装 yuna 壳桩（仅覆盖截图落盘通道）
function installShell(response: unknown): jest.Mock<Promise<unknown>, [string, ...unknown[]]> {
  const invoke = jest.fn(async (_channel: string, ..._args: unknown[]) => response);
  (window as unknown as { yunaShell: unknown }).yunaShell = {
    invoke,
    subscribeChat: () => () => undefined,
  };
  return invoke;
}

// info 构造 WebView 桩
function createWebViewRef(
  result: Awaited<ReturnType<EdgeWebViewRef['captureScreenshot']>>,
): EdgeWebViewRef {
  return {
    captureScreenshot: jest.fn(async () => result),
  } as unknown as EdgeWebViewRef;
}

describe('useEdgeScreenshot', () => {
  afterEach(() => {
    delete (window as unknown as { yunaShell?: unknown }).yunaShell;
  });

  it('截图成功后落盘并暴露虚拟路径', async () => {
    const invoke = installShell({ ok: true, relPath: SHOT });
    const webViewRef = createWebViewRef({
      success: true,
      dataUrl: 'data:image/png;base64,AAAA',
      rawBuffer: new Uint8Array(),
      width: 320,
      height: 200,
    });
    const { result } = renderHook(() =>
      useEdgeScreenshot({ tabId: 'tab-1', getWebViewRef: () => webViewRef }),
    );

    await act(async () => {
      await result.current.capture();
    });

    expect(result.current.screenshotId).toBe(SHOT);
    expect(result.current.error).toBeNull();
    expect(result.current.capturing).toBe(false);
    expect(invoke).toHaveBeenCalledWith('workspace:saveAttachment', {
      base64: 'AAAA',
      fileName: expect.stringMatching(/^edge-screenshot-\d+\.png$/),
    });
  });

  it('截图失败时给出错误且不落盘', async () => {
    const invoke = installShell({ ok: true, relPath: SHOT });
    const webViewRef = createWebViewRef({
      success: false,
      error: '视图不可用',
      errorCode: 'VIEW_GONE',
    });
    const { result } = renderHook(() =>
      useEdgeScreenshot({ tabId: 'tab-1', getWebViewRef: () => webViewRef }),
    );

    await act(async () => {
      await result.current.capture();
    });

    expect(result.current.screenshotId).toBeNull();
    expect(result.current.error).toContain('视图不可用');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('落盘失败时给出错误', async () => {
    installShell({ ok: false, error: 'too-large' });
    const webViewRef = createWebViewRef({
      success: true,
      dataUrl: 'data:image/png;base64,AAAA',
      rawBuffer: new Uint8Array(),
      width: 320,
      height: 200,
    });
    const { result } = renderHook(() =>
      useEdgeScreenshot({ tabId: 'tab-1', getWebViewRef: () => webViewRef }),
    );

    await act(async () => {
      await result.current.capture();
    });

    expect(result.current.screenshotId).toBeNull();
    expect(result.current.error).toBe('截图保存失败');
  });

  it('切换标签页清理已附加截图', async () => {
    installShell({ ok: true, relPath: SHOT });
    const webViewRef = createWebViewRef({
      success: true,
      dataUrl: 'data:image/png;base64,AAAA',
      rawBuffer: new Uint8Array(),
      width: 320,
      height: 200,
    });
    const { result, rerender } = renderHook(
      ({ tabId }: { tabId: string }) =>
        useEdgeScreenshot({ tabId, getWebViewRef: () => webViewRef }),
      { initialProps: { tabId: 'tab-1' } },
    );

    await act(async () => {
      await result.current.capture();
    });
    expect(result.current.screenshotId).toBe(SHOT);

    rerender({ tabId: 'tab-2' });
    expect(result.current.screenshotId).toBeNull();
  });
});
