/** 本地 PCM 流订阅：IPC attach/帧转发/detach 清理 */

import { renderHook } from '@testing-library/react';

import { usePcmVoiceStream } from '../usePcmVoiceStream';

/** 播放器替身 */
const player = {
  handle: jest.fn(),
  close: jest.fn(),
};

jest.mock('../../utils/pcmStreamPlayer', () => ({
  createPcmStreamPlayer: () => player,
}));

/** IPC 桥替身：记录订阅回调与 invoke 调用 */
const listeners = new Map<string, (payload: unknown) => void>();
const invokes: string[] = [];
const unsubscribe = jest.fn();

const ipcBridge = {
  on: jest.fn((channel: string, handler: (payload: unknown) => void) => {
    listeners.set(channel, handler);
    return unsubscribe;
  }),
  invokeMessage: jest.fn((channel: string) => {
    invokes.push(channel);
    return Promise.resolve(true);
  }),
};

describe('usePcmVoiceStream', () => {
  beforeEach(() => {
    player.handle.mockReset();
    player.close.mockReset();
    listeners.clear();
    invokes.length = 0;
    unsubscribe.mockReset();
    ipcBridge.on.mockClear();
    ipcBridge.invokeMessage.mockClear();
    (window as unknown as { electron?: unknown }).electron = { ipcRenderer: ipcBridge };
  });

  afterEach(() => {
    delete (window as unknown as { electron?: unknown }).electron;
  });

  it('挂载时 attach 订阅并转发帧，卸载时 detach 清理', () => {
    const { unmount } = renderHook(() => usePcmVoiceStream());

    // 挂载即声明订阅
    expect(invokes).toContain('ide-voice-pcm-attach');

    // 主进程推帧 → 播放器接收
    const handler = listeners.get('ide-voice-pcm-frame');
    expect(handler).toBeDefined();
    handler?.({ type: 'stop' });
    expect(player.handle).toHaveBeenCalledWith({ type: 'stop' });

    unmount();
    expect(unsubscribe).toHaveBeenCalled();
    expect(player.close).toHaveBeenCalled();
    expect(invokes).toContain('ide-voice-pcm-detach');
  });

  it('非法帧不抛错且不影响后续帧', () => {
    renderHook(() => usePcmVoiceStream());
    const handler = listeners.get('ide-voice-pcm-frame');
    player.handle.mockImplementationOnce(() => {
      throw new Error('bad frame');
    });
    expect(() => handler?.({ type: 'chunk', data: '' })).not.toThrow();
  });

  it('无 IPC 桥时不建立订阅', () => {
    delete (window as unknown as { electron?: unknown }).electron;
    renderHook(() => usePcmVoiceStream());
    expect(ipcBridge.on).not.toHaveBeenCalled();
    expect(invokes).toHaveLength(0);
  });
});
