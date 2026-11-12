import { act, renderHook } from '@testing-library/react';
import {
  useIdeWorkEvents,
  type IdeWorkEventCallbacks,
} from '../useIdeWorkEvents';

/** 桌宠事件回调 */
const createCallbacks = (
  onDownloadNotice: jest.Mock,
): IdeWorkEventCallbacks => ({
  onWorkStart: jest.fn(),
  onWorkEnd: jest.fn(),
  onWorkLong: jest.fn(),
  onWaitingInput: jest.fn(),
  onSubTaskSettled: jest.fn(),
  onWorkOutput: jest.fn(),
  onNotice: jest.fn(),
  onUsageReport: jest.fn(),
  onSettings: jest.fn(),
  onDownloadNotice,
});

describe('useIdeWorkEvents 下载通知', () => {
  it('分发主进程下载通知事件', () => {
    /** 捕获订阅回调 */
    let handler: ((payload: unknown) => void) | null = null;
    const unsubscribe = jest.fn();
    const originalElectron = window.electron;
    (window as unknown as { electron?: unknown }).electron = {
      pet: {
        onEvent: (callback: (payload: unknown) => void) => {
          handler = callback;
          return unsubscribe;
        },
        syncWorkState: jest.fn(),
      },
    };

    const onDownloadNotice = jest.fn();
    const { unmount } = renderHook(() =>
      useIdeWorkEvents(createCallbacks(onDownloadNotice)),
    );

    act(() => {
      handler?.({
        type: 'download-notice',
        kind: 'task',
        ok: true,
        title: '下载完成',
        body: 'demo.bin',
        speech: '下载完成：demo.bin',
      });
    });

    expect(onDownloadNotice).toHaveBeenCalledWith({
      kind: 'task',
      ok: true,
      title: '下载完成',
      body: 'demo.bin',
      speech: '下载完成：demo.bin',
    });

    unmount();
    (window as unknown as { electron?: unknown }).electron = originalElectron;
  });
});
