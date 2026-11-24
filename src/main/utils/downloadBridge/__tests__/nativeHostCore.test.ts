import { createRequire } from 'node:module';
import path from 'node:path';

/** 原生主机核心类型 */
interface HostCore {
  /** 默认消息上限 */
  DEFAULT_MAX_BYTES: number;
  /** 创建帧解码器 */
  createFrameDecoder: (options: { maxBytes?: number }) => {
    /** 追加数据 */
    push: (chunk: Buffer) => unknown[];
    /** 剩余字节 */
    pending: () => number;
  };
  /** 编码帧 */
  encodeFrame: (value: unknown, maxBytes?: number) => Buffer;
  /** 校验调用方 */
  validateCaller: (
    callerArg: string,
    messageOrigin: string,
    config: HostConfig,
  ) => { origin: string; browser: string };
  /** 校验提交消息 */
  validateSubmitMessage: (
    message: unknown,
    config: HostConfig,
    caller: { origin: string },
  ) => {
    requestId: string;
    token: string;
    port: number;
    origin: string;
    payload: Record<string, unknown>;
  };
  /** 校验地址 */
  validateUrl: (raw: unknown, allowPrivate: boolean) => URL;
  /** 判断私网 */
  isPrivateHost: (host: string) => boolean;
}

/** 主机配置 */
interface HostConfig {
  /** 主机名称 */
  hostName: string;
  /** 协议版本 */
  protocolVersion: number;
  /** Chromium 来源 */
  allowedOrigins: string[];
  /** Firefox 扩展 ID */
  allowedExtensions: string[];
  /** 桥接端口 */
  bridgePorts: number[];
  /** 桥接地址 */
  bridgeHost: string;
}

/** 主机核心模块 */
const nodeRequire = createRequire(__filename);

/** 主机核心模块 */
const core = nodeRequire(
  path.join(__dirname, '../../../../../resources/native-host/host-core.js'),
) as HostCore;

/** Chromium 扩展 ID */
const EXT_ID = 'a'.repeat(32);

/** 主机配置样例 */
const CONFIG: HostConfig = {
  hostName: 'com.yuna.download_host',
  protocolVersion: 1,
  allowedOrigins: [`chrome-extension://${EXT_ID}`],
  allowedExtensions: ['download-bridge@yuna.local'],
  bridgePorts: [17832],
  bridgeHost: '127.0.0.1',
};

/** 生成提交消息 */
const buildSubmit = (overrides: Record<string, unknown> = {}) => ({
  type: 'submit',
  requestId: 'submit-1',
  origin: `chrome-extension://${EXT_ID}`,
  token: 'token_abcdefghijklmnopqrstuvwxyz',
  bridgePort: 17832,
  payload: {
    url: 'https://cdn.example.com/index.m3u8',
    referrer: 'https://example.com/watch',
    headers: { accept: '*/*', 'x-bad': 'drop-me' },
    cookies: [{ name: 'sid', value: 'secret' }],
    media: { kind: 'hls', playlistType: 'master', variantCount: 2 },
    ...((overrides.payload as Record<string, unknown>) ?? {}),
  },
  ...overrides,
});

describe('原生消息帧', () => {
  it('按小端长度前缀解码分段数据', () => {
    const decoder = core.createFrameDecoder({ maxBytes: 1024 });
    const first = core.encodeFrame({ type: 'ping' });
    const second = core.encodeFrame({ type: 'submit' });
    const combined = Buffer.concat([first, second]);
    expect(decoder.push(combined.subarray(0, 3))).toEqual([]);
    expect(decoder.push(combined.subarray(3, 7))).toEqual([]);
    const messages = decoder.push(combined.subarray(7));
    expect(messages).toEqual([{ type: 'ping' }, { type: 'submit' }]);
    expect(decoder.pending()).toBe(0);
    expect(first.readUInt32LE(0)).toBe(first.length - 4);
  });

  it('拒绝超长与非法 JSON 帧', () => {
    const decoder = core.createFrameDecoder({ maxBytes: 4 });
    const oversized = Buffer.alloc(4);
    oversized.writeUInt32LE(5, 0);
    expect(() => decoder.push(oversized)).toThrow('消息长度不合法');

    const invalid = Buffer.from([2, 0, 0, 0, 0x7b, 0x7b]);
    const small = core.createFrameDecoder({ maxBytes: 16 });
    expect(() => small.push(invalid)).toThrow('消息不是合法 JSON');
  });

  it('编码结果不超过上限', () => {
    expect(() => core.encodeFrame({ value: 'x'.repeat(20) }, 8)).toThrow(
      '响应消息过大',
    );
  });
});

describe('原生消息安全校验', () => {
  it('只接受登记的 Chromium 与 Firefox 来源', () => {
    expect(
      core.validateCaller(
        `chrome-extension://${EXT_ID}`,
        `chrome-extension://${EXT_ID}`,
        CONFIG,
      ),
    ).toEqual({ origin: `chrome-extension://${EXT_ID}`, browser: 'chromium' });

    expect(
      core.validateCaller(
        `chrome-extension://${EXT_ID}/`,
        `chrome-extension://${EXT_ID}`,
        CONFIG,
      ),
    ).toEqual({ origin: `chrome-extension://${EXT_ID}`, browser: 'chromium' });

    expect(
      core.validateCaller(
        'download-bridge@yuna.local',
        'moz-extension://11111111-2222-3333-4444-555555555555',
        CONFIG,
      ).browser,
    ).toBe('firefox');

    expect(() =>
      core.validateCaller(
        `chrome-extension://${'b'.repeat(32)}`,
        `chrome-extension://${'b'.repeat(32)}`,
        CONFIG,
      ),
    ).toThrow('扩展来源未被允许');
    expect(() =>
      core.validateCaller(
        `chrome-extension://${EXT_ID}`,
        `chrome-extension://${'b'.repeat(32)}`,
        CONFIG,
      ),
    ).toThrow('消息来源与调用方不一致');
  });

  it('校验提交消息并剥离未知字段', () => {
    const result = core.validateSubmitMessage(
      buildSubmit(),
      CONFIG,
      { origin: `chrome-extension://${EXT_ID}` },
    );
    expect(result.port).toBe(17832);
    expect(result.payload.url).toBe('https://cdn.example.com/index.m3u8');
    expect(result.payload.headers).toEqual({ accept: '*/*' });
    expect(result.payload.media).toEqual({
      kind: 'hls',
      playlistType: 'master',
      variantCount: 2,
    });
  });

  it('拒绝令牌、端口、私网与 DRM 媒体', () => {
    expect(() =>
      core.validateSubmitMessage(
        buildSubmit({ token: 'short' }),
        CONFIG,
        { origin: `chrome-extension://${EXT_ID}` },
      ),
    ).toThrow('访问令牌不合法');
    expect(() =>
      core.validateSubmitMessage(
        buildSubmit({ bridgePort: 9999 }),
        CONFIG,
        { origin: `chrome-extension://${EXT_ID}` },
      ),
    ).toThrow('桥接端口不在允许范围');
    expect(() =>
      core.validateSubmitMessage(
        buildSubmit({ payload: { url: 'http://127.0.0.1/a.m3u8' } }),
        CONFIG,
        { origin: `chrome-extension://${EXT_ID}` },
      ),
    ).toThrow('拒绝私网地址');
    expect(() =>
      core.validateSubmitMessage(
        buildSubmit({
          payload: {
            url: 'https://cdn.example.com/index.m3u8',
            media: { kind: 'hls', drm: true },
          },
        }),
        CONFIG,
        { origin: `chrome-extension://${EXT_ID}` },
      ),
    ).toThrow('不支持 DRM 或加密媒体流');
    expect(() =>
      core.validateSubmitMessage(
        buildSubmit({
          payload: {
            url: 'https://cdn.example.com/index.mp4',
            media: { kind: 'hls' },
          },
        }),
        CONFIG,
        { origin: `chrome-extension://${EXT_ID}` },
      ),
    ).toThrow('媒体地址不是受支持的清单');
  });

  it('丢弃非 http(s) 来源页面而不是拒绝整单', () => {
    const origin = { origin: `chrome-extension://${EXT_ID}` };
    const nonHttpReferrers = [
      'about:client',
      'blob:https://vdownload.example.com/407484',
      'file:///C:/tmp/page.html',
      `chrome-extension://${EXT_ID}/page.html`,
      'http://127.0.0.1/page',
    ];
    for (const referrer of nonHttpReferrers) {
      const result = core.validateSubmitMessage(
        buildSubmit({
          payload: {
            url: 'https://cdn.example.com/a.mp4',
            media: undefined,
            referrer,
          },
        }),
        CONFIG,
        origin,
      );
      expect(result.payload.url).toBe('https://cdn.example.com/a.mp4');
      expect(result.payload.referrer).toBeUndefined();
    }

    const kept = core.validateSubmitMessage(
      buildSubmit({
        payload: {
          url: 'https://cdn.example.com/a.mp4',
          media: undefined,
          referrer: 'https://hanime1.me/',
        },
      }),
      CONFIG,
      origin,
    );
    expect(kept.payload.referrer).toBe('https://hanime1.me/');
  });

  it('主下载地址非白名单协议仍然拒绝', () => {
    expect(() =>
      core.validateSubmitMessage(
        buildSubmit({
          payload: {
            url: 'blob:https://vdownload.example.com/407484',
            media: undefined,
          },
        }),
        CONFIG,
        { origin: `chrome-extension://${EXT_ID}` },
      ),
    ).toThrow('不支持的下载协议');
  });

  it('识别私网地址', () => {
    expect(core.isPrivateHost('192.168.1.1')).toBe(true);
    expect(core.isPrivateHost('8.8.8.8')).toBe(false);
    expect(core.isPrivateHost('nas.local')).toBe(true);
    expect(core.isPrivateHost('example.com')).toBe(false);
    expect(() => core.validateUrl('file:///etc/passwd', false)).toThrow(
      '不支持的下载协议',
    );
    try {
      core.validateUrl('file:///etc/passwd', false);
    } catch (error) {
      expect((error as { code?: string }).code).toBe('unsupported-protocol');
    }
  });
});
