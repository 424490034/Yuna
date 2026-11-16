/**
 * Edge 语音 403 时钟校正重试
 * @jest-environment node
 */

const mockSockets: MockWebSocket[] = [];

/** 可手动触发事件的 WebSocket 替身 */
class MockWebSocket {
  /** 连接地址 */
  readonly url: string;
  /** 事件处理器 */
  private handlers: Record<string, Array<(...args: unknown[]) => void>> = {};

  constructor(url: string) {
    this.url = url;
    mockSockets.push(this);
  }

  /** 注册事件 */
  on(event: string, handler: (...args: never[]) => void): this {
    const list = this.handlers[event] ?? [];
    list.push(handler as (...args: unknown[]) => void);
    this.handlers[event] = list;
    return this;
  }

  /** 移除全部监听 */
  removeAllListeners(): void {
    this.handlers = {};
  }

  /** 模拟关闭 */
  close(): void {
    // 测试替身无需真实关闭
  }

  /** 模拟发送 */
  send(): void {
    // 测试替身无需真实发送
  }

  /** 触发事件 */
  emit(event: string, ...args: unknown[]): void {
    for (const handler of this.handlers[event] ?? []) {
      handler(...args);
    }
  }
}

jest.mock('ws', () => ({
  __esModule: true,
  default: MockWebSocket,
}));

import {
  resetEdgeClockSkew,
  synthesizeEdgeAudio,
} from '../edgeProtocol';

/** 构造音频二进制帧 */
const audioFrame = (audio: string): Buffer => {
  const header = Buffer.from('Path:audio\r\nContent-Type:audio/mpeg');
  const prefix = Buffer.alloc(2);
  prefix.writeUInt16BE(header.length, 0);
  return Buffer.concat([prefix, header, Buffer.from(audio)]);
};

/** 等待重试连接建立 */
const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('Edge 403 时钟校正', () => {
  beforeEach(() => {
    mockSockets.length = 0;
    resetEdgeClockSkew();
  });

  it('403 携带服务端时间时校正并重试一次', async () => {
    const pending = synthesizeEdgeAudio('你好', 'zh-CN-XiaoxiaoNeural', {
      timeoutMs: 5000,
    });
    expect(mockSockets).toHaveLength(1);

    mockSockets[0].emit(
      'unexpected-response',
      {},
      {
        statusCode: 403,
        headers: { date: new Date(Date.now() + 600_000).toUTCString() },
        resume: jest.fn(),
      },
    );
    await flush();
    expect(mockSockets).toHaveLength(2);
    expect(mockSockets[1].url).not.toBe(mockSockets[0].url);

    mockSockets[1].emit('open');
    mockSockets[1].emit('message', audioFrame('mp3'), true);
    mockSockets[1].emit('message', Buffer.from('Path:turn.end'), false);

    await expect(pending).resolves.toEqual(Buffer.from('mp3'));
  });

  it('连续 403 只重试一次后失败', async () => {
    const pending = synthesizeEdgeAudio('你好', 'zh-CN-XiaoxiaoNeural', {
      timeoutMs: 5000,
    });
    const reject403 = () => ({
      statusCode: 403,
      headers: { date: new Date().toUTCString() },
      resume: jest.fn(),
    });

    mockSockets[0].emit('unexpected-response', {}, reject403());
    await flush();
    expect(mockSockets).toHaveLength(2);
    mockSockets[1].emit('unexpected-response', {}, reject403());

    await expect(pending).rejects.toMatchObject({ code: 'EDGE_TTS_FAILED' });
    expect(mockSockets).toHaveLength(2);
  });
});
