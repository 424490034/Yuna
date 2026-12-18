/**
 * nodeServer dshSpeech 接口单测：status/prepare/cancel 三 handler 契约
 *
 * dshSpeechService 依赖 electron app 与原生下载线，按替身注入隔离。
 *
 * @jest-environment node
 */
/** dshSpeechService 替身（隔离下载与原生依赖） */
const mockSnapshot = jest.fn(() => ({
  providers: [
    {
      id: 'sensevoice-local',
      downloadSources: ['https://example.invalid/tar.bz2'],
      preparation: {
        phase: 'unprepared',
        completedBytes: 0,
        totalBytes: 241_357_257,
        message: '',
      },
    },
  ],
}));
const mockPrepare = jest.fn();
const mockCancel = jest.fn();
const mockReady = jest.fn(() => false);
jest.mock('../../../../../aiRuntime/ide/plugins/cordis/services/dshSpeechService', () => ({
  createDshSpeechService: () => ({
    prepare: (...args: unknown[]) => mockPrepare(...args as [string]),
    snapshot: () => mockSnapshot(),
  }),
  cancelDshSpeechPreparation: () => mockCancel(),
  isDshAsrModelReady: () => mockReady(),
  resolveDshSenseVoiceRoot: () => 'C:/fake-root',
}));

/** 被测 handlers */
import dshSpeechStatus, {
  dshSpeechCancel,
  dshSpeechPrepare,
} from '../dshSpeech';

/** 构造 LogicFuncProps 最小形状（handler 忽略载荷内容） */
function makeRequest(): Parameters<typeof dshSpeechStatus>[0] {
  return {
    source: 0,
    requestBody: { data: {} },
    responseBody: {},
  } as unknown as Parameters<typeof dshSpeechStatus>[0];
}

describe('nodeServer dshSpeech 接口', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('status 返回 ready/phase/字节进度（空 message 不携带）', async () => {
    mockReady.mockReturnValue(false);
    mockSnapshot.mockReturnValue({
      providers: [
        {
          id: 'sensevoice-local',
          downloadSources: [],
          preparation: {
            phase: 'downloading',
            completedBytes: 1024,
            totalBytes: 241_357_257,
            message: '',
          },
        },
      ],
    });
    const res = await dshSpeechStatus(makeRequest());
    expect(res).toEqual({
      ready: false,
      phase: 'downloading',
      completedBytes: 1_024,
      totalBytes: 241_357_257,
    });
    expect('message' in res).toBe(false);
  });

  it('status 失败信息非空时透传 message', async () => {
    mockSnapshot.mockReturnValue({
      providers: [
        {
          id: 'sensevoice-local',
          downloadSources: [],
          preparation: {
            phase: 'failed',
            completedBytes: 0,
            totalBytes: 241_357_257,
            message: '网络不可达',
          },
        },
      ],
    });
    const res = await dshSpeechStatus(makeRequest());
    expect(res.phase).toBe('failed');
    expect(res.message).toBe('网络不可达');
  });

  it('status ready 态透传宿主就绪判定', async () => {
    mockReady.mockReturnValue(true);
    mockSnapshot.mockReturnValue({
      providers: [
        {
          id: 'sensevoice-local',
          downloadSources: [],
          preparation: {
            phase: 'ready',
            completedBytes: 241_357_257,
            totalBytes: 241_357_257,
            message: '',
          },
        },
      ],
    });
    const res = await dshSpeechStatus(makeRequest());
    expect(res.ready).toBe(true);
    expect(res.phase).toBe('ready');
  });

  it('prepare 转发宿主服务（providerId 固定 sensevoice-local）并返回 ok', async () => {
    const res = await dshSpeechPrepare(
      makeRequest() as unknown as Parameters<typeof dshSpeechPrepare>[0],
    );
    expect(mockPrepare).toHaveBeenCalledWith('sensevoice-local');
    expect(res).toEqual({ ok: true });
  });

  it('cancel 转发取消且返回 ok', async () => {
    const res = await dshSpeechCancel(
      makeRequest() as unknown as Parameters<typeof dshSpeechCancel>[0],
    );
    expect(mockCancel).toHaveBeenCalled();
    expect(res).toEqual({ ok: true });
  });
});
