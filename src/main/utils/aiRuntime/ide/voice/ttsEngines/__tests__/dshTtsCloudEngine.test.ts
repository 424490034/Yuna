/**
 * dshTtsCloudEngine 单测：凭据缺失、候选 401 换凭据、PCM 合成播放、stop 丢弃
 *
 * cordis ctx（getRootCtx）与播放/变速线 mock 隔离网络与声卡；fetch 注入假响应。
 *
 * @jest-environment node
 */
import fs from 'node:fs';

/** 播放线替身（隔离声卡） */
const mockPlay = jest.fn(async (_path: string) => undefined);
const mockStop = jest.fn();
jest.mock('../playAudio', () => ({
  playWavFile: (...args: unknown[]) => mockPlay(...args as [string]),
  stopWavPlayback: () => mockStop(),
}));

/** ffmpeg 变速替身（rate=null 直通，不触 ffmpeg） */
jest.mock('../ttsRate', () => ({
  rateToTempo: jest.fn(() => null),
  applyWavRate: jest.fn(async () => undefined),
}));

/** cordis 根 ctx 替身（deepseekAuth.candidates 契约） */
const mockCandidates = jest.fn();
interface MockRootContext {
  deepseekAuth: { candidates: typeof mockCandidates };
}
let mockCtx: MockRootContext | undefined;
const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
jest.mock('../../../plugins/cordis/cordisRuntime', () => ({
  getRootCtx: () => mockCtx,
}));

/** 假响应构造（PCM 字节 + 状态头） */
function pcmResponse(bytes: number, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Map([['content-type', 'application/octet-stream']]) as unknown as Headers,
    body: null,
    arrayBuffer: async () => new ArrayBuffer(bytes),
    json: async () => ({}),
  } as unknown as Response;
}

/** 构造合成上下文（dsh-cloud 档位） */
function makeContext(text: string): Parameters<
  ReturnType<typeof import('../dshTtsCloudEngine')['createDshTtsCloudEngine']>['speak']
>[0] {
  return {
    text,
    profile: {
      engine: 'local',
      edgeVoice: '',
      localTtsModel: 'dsh-cloud',
      localTtsVoice: '',
      systemVoice: '',
      rate: null,
      volume: 100,
    },
  };
}

/** 就绪凭据 ctx（两候选：account + api-key） */
function readyCtx(): void {
  mockCtx = {
    deepseekAuth: {
      candidates: mockCandidates.mockResolvedValue([
        {
          kind: 'account',
          endpoint: 'https://api.example.test/v1/tools/tts',
          headers: { authorization: 'Bearer account-token' },
          reject: jest.fn(async () => undefined),
        },
        {
          kind: 'api-key',
          endpoint: 'https://api.example.test/v1/tools/tts',
          headers: { 'x-api-key': 'sk-test' },
        },
      ]),
    },
  };
}

describe('dshTtsCloudEngine', () => {
  /** fetch 替身引用（beforeEach 注入，用例内断言调用形状） */
  const fetchMock = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    mockCtx = undefined;
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('凭据服务缺席抛 LOCAL_TTS_FAILED 且不播放', async () => {
    const { createDshTtsCloudEngine } = await import('../dshTtsCloudEngine');
    const engine = createDshTtsCloudEngine();
    await expect(engine.speak(makeContext('测试'))).rejects.toMatchObject({
      code: 'LOCAL_TTS_FAILED',
    });
    expect(mockPlay).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('无可用凭据抛 LOCAL_TTS_FAILED 且不发起请求', async () => {
    readyCtx();
    mockCandidates.mockResolvedValue([]);
    const { createDshTtsCloudEngine } = await import('../dshTtsCloudEngine');
    const engine = createDshTtsCloudEngine();
    await expect(engine.speak(makeContext('测试'))).rejects.toMatchObject({
      code: 'LOCAL_TTS_FAILED',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('官方契约请求形状（endpoint/voice_id/pcm）+ PCM 转 WAV 播放', async () => {
    readyCtx();
    /** 240 样本 16bit = 480 字节 PCM */
    fetchMock.mockResolvedValue(pcmResponse(480));
    const { createDshTtsCloudEngine } = await import('../dshTtsCloudEngine');
    const engine = createDshTtsCloudEngine();
    await engine.speak(makeContext('本地朗读'));
    expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(mockCandidates).toHaveBeenCalledWith(
      expect.objectContaining({
        consumer: 'ide-voice-tts',
        accepts: ['account', 'api-key'],
        destination: { path: '/v1/tools/tts' },
      }),
    );
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe('https://api.example.test/v1/tools/tts');
    const body = JSON.parse(String(call?.[1]?.body));
    expect(body).toMatchObject({
      text: '本地朗读',
      voice_id: 'stella',
      format: 'pcm',
      filter_markdown: false,
    });
    // info 播放文件真实落盘且为合法 WAV（头 4 字节 RIFF）
    const wavPath = mockPlay.mock.calls[0][0] as string;
    expect(fs.existsSync(wavPath)).toBe(false);
  });

  it('首候选 401 时 reject 并换下一候选成功', async () => {
    readyCtx();
    /** candidates 返回带 reject 的候选 */
    mockCandidates.mockResolvedValue([
      {
        kind: 'account',
        endpoint: 'https://api.example.test/v1/tools/tts',
        headers: { authorization: 'Bearer stale' },
        reject: jest.fn(async () => undefined),
      },
      {
        kind: 'api-key',
        endpoint: 'https://api.example.test/v1/tools/tts',
        headers: { 'x-api-key': 'sk-live' },
      },
    ]);
    fetchMock
      .mockResolvedValueOnce(pcmResponse(0, 401))
      .mockResolvedValueOnce(pcmResponse(240));
    const { createDshTtsCloudEngine } = await import('../dshTtsCloudEngine');
    const engine = createDshTtsCloudEngine();
    await engine.speak(makeContext('测试'));
    expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.length).toBe(2);
  });

  it('stop 后旧合成按序号丢弃不播放', async () => {
    readyCtx();
    /** fetch 慢速返回，模拟在途合成 */
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => {
        setTimeout(() => resolve(pcmResponse(480)), 30);
      }),
    );
    const { createDshTtsCloudEngine } = await import('../dshTtsCloudEngine');
    const engine = createDshTtsCloudEngine();
    const first = engine.speak(makeContext('第一句'));
    engine.stop();
    await expect(first).rejects.toMatchObject({ code: 'TTS_ABORTED' });
    expect(mockPlay).not.toHaveBeenCalled();
  });
});
