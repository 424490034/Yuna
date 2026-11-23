/**
 * @jest-environment node
 */
// info 中继扩展截图字节预算测试：超限回落 JPEG 缩略图，正常图保留原始字节

import { createExtensionSandbox } from './helpers/extensionSandbox';

/** 中继截图 API 子集 */
interface CaptureApi {
  captureTab(tabId: number, options: Record<string, unknown>): Promise<unknown>;
  base64ByteLength(data: string): number;
  MAX_CAPTURE_BYTES: number;
}

/** 中继截图命名空间 */
interface CaptureRelay {
  capture: CaptureApi;
}

/** 伪装画布记录 */
interface CanvasDraw {
  /** 输出宽 */
  width: number;
  /** 输出高 */
  height: number;
}

/**
 * 构造带画布桩的扩展沙箱
 * @param dataUrl 可见标签截图 data URL
 * @param bitmapSize 解码位图尺寸
 */
function loadCapture(dataUrl: string, bitmapSize: { width: number; height: number }) {
  const draws: CanvasDraw[] = [];
  const encodeTypes: string[] = [];
  // info 画布桩：PNG 固定 2000 字节，JPEG 固定 400 字节
  class FakeOffscreenCanvas {
    /** 输出宽 */
    readonly width: number;
    /** 输出高 */
    readonly height: number;

    /**
     * 创建画布
     * @param width 输出宽
     * @param height 输出高
     */
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }

    /** 获取 2D 上下文桩 */
    getContext(): { drawImage: () => void } {
      return {
        drawImage: () => {
          draws.push({ width: this.width, height: this.height });
        },
      };
    }

    /**
     * 编码为 Blob 桩
     * @param options 编码选项
     */
    async convertToBlob(options: { type: string }) {
      encodeTypes.push(options.type);
      const size = options.type === 'image/jpeg' ? 400 : 2000;
      return { arrayBuffer: async () => new Uint8Array(size).buffer };
    }
  }
  const chrome = {
    tabs: {
      get: async (tabId: number) => ({
        id: tabId,
        active: true,
        windowId: 1,
        url: 'https://capture.example/',
      }),
      captureVisibleTab: async () => dataUrl,
      sendMessage: async () => true,
    },
  };
  const sandbox = createExtensionSandbox({
    globals: {
      chrome,
      Uint8Array,
      btoa: (binary: string) => Buffer.from(binary, 'binary').toString('base64'),
      fetch: async () => ({ blob: async () => ({}) }),
      createImageBitmap: async () => ({
        width: bitmapSize.width,
        height: bitmapSize.height,
        close: () => undefined,
      }),
      OffscreenCanvas: FakeOffscreenCanvas,
    },
  });
  sandbox.run('worker/protocol.js');
  sandbox.run('worker/capture.js');
  return {
    relay: sandbox.relay() as unknown as CaptureRelay,
    draws,
    encodeTypes,
  };
}

describe('relay capture 字节预算', () => {
  it('未超字节上限时返回原始 PNG 数据', async () => {
    const dataUrl = `data:image/png;base64,${'A'.repeat(100)}`;
    const { relay, encodeTypes } = loadCapture(dataUrl, { width: 100, height: 80 });
    const result = (await relay.capture.captureTab(7, { mode: 'viewport' })) as {
      image: { data: string; mimeType: string };
      width: number;
      height: number;
    };
    expect(result.image.mimeType).toBe('image/png');
    expect(result.image.data).toBe('A'.repeat(100));
    expect(result.width).toBe(100);
    expect(result.height).toBe(80);
    expect(encodeTypes).toEqual([]);
  });

  it('超字节上限时回落 JPEG 缩略图并收敛长边', async () => {
    const dataUrl = `data:image/png;base64,${'A'.repeat(3_000_000)}`;
    const { relay, draws } = loadCapture(dataUrl, { width: 2000, height: 1000 });
    const result = (await relay.capture.captureTab(8, { mode: 'viewport' })) as {
      image: { data: string; mimeType: string };
      width: number;
      height: number;
    };
    expect(result.image.mimeType).toBe('image/jpeg');
    expect(result.width).toBe(1280);
    expect(result.height).toBe(640);
    expect(draws.at(-1)).toEqual({ width: 1280, height: 640 });
    expect(relay.capture.base64ByteLength(result.image.data)).toBeLessThanOrEqual(
      relay.capture.MAX_CAPTURE_BYTES,
    );
  });

  it('区域截图超字节上限时同样回落缩略图', async () => {
    const dataUrl = `data:image/png;base64,${'A'.repeat(1_000)}`;
    const { relay, encodeTypes } = loadCapture(dataUrl, { width: 1200, height: 800 });
    const result = (await relay.capture.captureTab(9, {
      mode: 'region',
      rect: { x: 0, y: 0, width: 600, height: 400 },
      viewport: { width: 1200, height: 800 },
      maxBytes: 500,
    })) as {
      image: { mimeType: string };
      width: number;
      height: number;
    };
    expect(result.image.mimeType).toBe('image/jpeg');
    expect(result.width).toBe(600);
    expect(result.height).toBe(400);
    expect(encodeTypes).toContain('image/png');
    expect(encodeTypes).toContain('image/jpeg');
  });
});
