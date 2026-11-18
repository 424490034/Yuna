/** 本地 PCM 流订阅：EventSource 帧转发与卸载清理 */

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

jest.mock('../../../../config/setupAxios', () => ({
  getServePort: () => 1234,
}));

/** EventSource 替身 */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  url: string;
  onmessage: ((event: { data: string }) => void) | null = null;
  close = jest.fn();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }
}

describe('usePcmVoiceStream', () => {
  beforeEach(() => {
    player.handle.mockReset();
    player.close.mockReset();
    FakeEventSource.instances = [];
    (global as unknown as { EventSource: typeof FakeEventSource }).EventSource = FakeEventSource;
  });

  it('订阅本地 PCM 流并转发帧，卸载时关闭连接', () => {
    const { unmount } = renderHook(() => usePcmVoiceStream());
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0].url).toBe('http://localhost:1234/api/ide/voice/pcm-stream');

    FakeEventSource.instances[0].onmessage?.({ data: JSON.stringify({ type: 'stop' }) });
    expect(player.handle).toHaveBeenCalledWith({ type: 'stop' });

    unmount();
    expect(FakeEventSource.instances[0].close).toHaveBeenCalled();
    expect(player.close).toHaveBeenCalled();
  });
});
