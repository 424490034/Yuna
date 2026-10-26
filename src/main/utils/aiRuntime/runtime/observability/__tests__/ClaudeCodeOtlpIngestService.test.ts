/**
 * @jest-environment node
 */
// info OTLP 摄取服务单测：span 映射、启动回调落库、停止释放
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

const mockBridge = {
  isRunning: jest.fn(() => false),
  start: jest.fn(async () => {
    mockBridge.isRunning.mockReturnValue(true);
    return { port: 1234, host: '127.0.0.1' };
  }),
  stop: jest.fn(async () => {
    mockBridge.isRunning.mockReturnValue(false);
  }),
  getPort: jest.fn(() => 1234),
  enableAuth: jest.fn(() => 'test-token'),
  getAuthToken: jest.fn(() => 'test-token'),
};
jest.mock('../ClaudeCodeTraceBridgeService', () => ({
  getClaudeCodeTraceBridgeService: () => mockBridge,
}));

import type { TraceStorageService } from '../../../observability/storage/TraceStorageService';
import type { SpanEntity as OtlpSpanEntity } from '../ClaudeCodeOtlpAdapter';
import type { ClaudeCodeOtlpParseResult } from '../ClaudeCodeOtlpAdapter';
import {
  ingestClaudeCodeOtlpPayload,
  startClaudeCodeOtlpIngest,
  stopClaudeCodeOtlpIngest,
  toObservabilitySpanEntity,
} from '../ClaudeCodeOtlpIngestService';

// info 构造 OTLP span 实体
function createOtlpSpan(): OtlpSpanEntity {
  return {
    spanId: 'b'.repeat(16),
    traceId: 'a'.repeat(32),
    parentSpanId: undefined,
    name: 'llm.chat',
    kind: 3,
    startTimeUnixNano: '1000000',
    endTimeUnixNano: '2000000',
    attributes: {
      'gen_ai.usage.input_tokens': 12,
      'trace.topicId': 'topic-1',
      nested: { value: 1 },
    },
    events: [{ name: 'first-token', timeUnixNano: '1500000' }],
    links: [],
    status: { code: 1 },
  };
}

// info 构造 trace 存储替身
function createStorage(): TraceStorageService {
  return { saveEntity: jest.fn() } as unknown as TraceStorageService;
}

describe('ClaudeCodeOtlpIngestService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBridge.isRunning.mockReturnValue(false);
  });

  // info span 映射：id/traceId/时长/属性/事件/状态
  it('把 OTLP span 映射为 TraceStorageService SpanEntity', () => {
    const entity = toObservabilitySpanEntity(createOtlpSpan());

    expect(entity).toMatchObject({
      id: 'b'.repeat(16),
      traceId: 'a'.repeat(32),
      name: 'llm.chat',
      kind: 'CLIENT',
      status: 'OK',
      startTime: 1,
      endTime: 2,
      isEnd: true,
    });
    expect(entity.attributes?.['gen_ai.usage.input_tokens']).toBe(12);
    expect(entity.attributes?.['nested']).toBe('{"value":1}');
    expect(entity.events?.[0]?.name).toBe('first-token');
  });

  // info 启动桥接并落库回调收到的 span
  it('启动后把解析结果写入 storage', async () => {
    const storage = createStorage();
    const started = await startClaudeCodeOtlpIngest(storage);
    expect(started).toBe(true);
    expect(mockBridge.start).toHaveBeenCalledWith(
      expect.any(Function),
      { requireDeveloperMode: false },
    );

    const startCalls = mockBridge.start.mock.calls as unknown as Array<
      [(result: ClaudeCodeOtlpParseResult) => void, { requireDeveloperMode?: boolean }]
    >;
    const onData = startCalls[0][0];
    onData({ spans: [createOtlpSpan()], logs: [] });

    expect(storage.saveEntity).toHaveBeenCalledTimes(1);
  });

  // info 直接摄取 OTLP JSON 并落库
  it('ingestClaudeCodeOtlpPayload 解析并落库', async () => {
    const storage = createStorage();
    await startClaudeCodeOtlpIngest(storage);

    const payload = JSON.stringify({
      resourceSpans: [
        {
          scopeSpans: [
            {
              spans: [
                {
                  traceId: 'c'.repeat(32),
                  spanId: 'd'.repeat(16),
                  name: 'tool.run',
                  kind: 1,
                  startTimeUnixNano: '3000000',
                  endTimeUnixNano: '4000000',
                },
              ],
            },
          ],
        },
      ],
    });
    const result = ingestClaudeCodeOtlpPayload(payload);

    expect(result.spans).toHaveLength(1);
    expect(storage.saveEntity).toHaveBeenCalledTimes(1);
  });

  // info 停止后释放桥接服务
  it('停止时关闭桥接服务', async () => {
    const storage = createStorage();
    await startClaudeCodeOtlpIngest(storage);
    await stopClaudeCodeOtlpIngest();

    expect(mockBridge.stop).toHaveBeenCalled();
    expect(mockBridge.isRunning()).toBe(false);
  });
});
