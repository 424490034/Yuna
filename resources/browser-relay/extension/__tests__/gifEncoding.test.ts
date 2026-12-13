/**
 * @jest-environment node
 */
// info 离屏 GIF 编码：版面计算与服务工作线程触发封装的协议形状

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { canvasSize, frameLayout } from '../offscreen/layout.js';

/** 消息发送记录 */
interface SentMessage {
  yuna: string;
  frames: Array<{ data: string; width: number; height: number; delayMs: number }>;
}

/** 消息监听器 */
type MessageListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (value: unknown) => void,
) => boolean;

/** worker gif 模块接口 */
interface WorkerGif {
  PANEL_ENCODE_GIF: string;
  encodeGif(
    frames: Array<{ data: Uint8ClampedArray | ArrayBuffer; width: number; height: number; delayMs?: number }>,
    options?: { timeoutMs?: number },
  ): Promise<{ base64: string; mime: string; byteLength: number }>;
  installGifExport(): void;
}

/** 已加载的 worker gif 模块与消息监听器 */
interface LoadedWorkerGif {
  gif: WorkerGif;
  listeners: MessageListener[];
}

/** 在隔离上下文加载 worker/gif.js */
function loadWorkerGif(sent: SentMessage[]): LoadedWorkerGif {
  const file = path.join(__dirname, '..', 'worker', 'gif.js');
  const code = readFileSync(file, 'utf8');
  const listeners: MessageListener[] = [];
  const context: Record<string, unknown> = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Number,
    String,
    Array,
    Object,
    Math,
    Uint8ClampedArray,
    Uint8Array,
    ArrayBuffer,
    btoa,
    atob,
    chrome: {
      runtime: {
        getURL: (value: string) => `chrome-extension://test/${value}`,
        getContexts: async () => [],
        sendMessage: async (message: SentMessage) => {
          sent.push(message);
          return { ok: true, base64: 'AAAA', mime: 'image/gif', byteLength: 4 };
        },
        onMessage: {
          addListener: (listener: MessageListener) => {
            listeners.push(listener);
          },
        },
        ContextType: { OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT' },
      },
      offscreen: {
        createDocument: async () => undefined,
        closeDocument: async () => undefined,
        Reason: { BLOBS: 'BLOBS' },
      },
    },
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = context.YunaRelay as { gif: WorkerGif };
  return { gif: relay.gif, listeners };
}

describe('browser-relay 离屏 GIF 版面', () => {
  it('画布尺寸取第一帧', () => {
    expect(canvasSize([{ width: 320, height: 200 }])).toEqual({ width: 320, height: 200 });
  });

  it('尺寸非法时抛错', () => {
    expect(() => canvasSize([])).toThrow('没有可导出的截图帧');
    expect(() => canvasSize([{ width: 0, height: 10 }])).toThrow('GIF 帧缺少合法尺寸');
  });

  it('按画布宽度计算缩放与默认延迟', () => {
    const layout = frameLayout({ width: 640, height: 400 }, { width: 320, height: 200 }, 0, 2);
    expect(layout.scale).toBe(2);
    expect(layout.delay).toBe(800);
  });

  it('最后一帧额外停留', () => {
    const layout = frameLayout({ width: 320, height: 200 }, { width: 320, height: 200, delayMs: 500 }, 1, 2);
    expect(layout.delay).toBe(1500);
  });
});

describe('browser-relay 离屏 GIF 触发封装', () => {
  it('把像素转成 base64 并触发离屏编码', async () => {
    const sent: SentMessage[] = [];
    const { gif } = loadWorkerGif(sent);
    const result = await gif.encodeGif([
      { data: new Uint8ClampedArray([255, 0, 0, 255]), width: 1, height: 1, delayMs: 100 },
    ]);
    expect(result.base64).toBe('AAAA');
    expect(sent).toHaveLength(1);
    expect(sent[0].yuna).toBe('encode-gif');
    expect(sent[0].frames[0].data).toBe(btoa(String.fromCharCode(255, 0, 0, 255)));
    expect(sent[0].frames[0].delayMs).toBe(100);
  });

  it('面板消息入口回执编码结果', async () => {
    const sent: SentMessage[] = [];
    const { gif, listeners } = loadWorkerGif(sent);
    gif.installGifExport();
    expect(listeners).toHaveLength(1);
    const reply = await new Promise<unknown>((resolve) => {
      const accepted = listeners[0](
        {
          yuna: gif.PANEL_ENCODE_GIF,
          frames: [{ data: new Uint8ClampedArray([0, 255, 0, 255]), width: 1, height: 1, delayMs: 50 }],
        },
        {},
        resolve,
      );
      expect(accepted).toBe(true);
    });
    expect(reply).toEqual({ ok: true, base64: 'AAAA', mime: 'image/gif', byteLength: 4 });
  });
});
