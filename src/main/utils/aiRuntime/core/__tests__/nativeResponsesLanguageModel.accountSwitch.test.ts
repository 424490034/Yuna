/**
 * Responses 模型账号回切链状态归属单测
 *
 * 覆盖：跨账号回切时 second round 的链头必须归属新账号，
 * 不得用旧账号的 previous_response_id 配新账号鉴权；同账号续接不重复回调。
 *
 * @jest-environment node
 */

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../../observability', () => ({
  customFetch: jest.fn(),
  isTracePreferenceEnabled: () => false,
  createHttpTraceFetch: (baseFetch: unknown) => baseFetch,
}));

import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import {
  clearAuthRotationState,
  createAuthRotationSelector,
} from '../authRotationFetch';
import { createOpenAIResponsesLanguageModel } from '../nativeResponsesLanguageModel';
import { customFetch } from '../../observability';

/** 账号级会话状态模块（账号切换回调的可观测副作用） */
const sessionStateCore = jest.requireActual<typeof import('../providerSessionStateCore')>(
  '../providerSessionStateCore',
);

/** 测试 provider 标识（与模型配置一致，保证共用同一鉴权池） */
const PROVIDER = 'openai';
/** 测试主 Key */
const PRIMARY_KEY = 'key-a';
/** 测试兄弟账户 Key */
const SIBLING_KEY = 'key-b';

/** 构造指定角色的对话 prompt（轮次越多 input 条数越多，便于链式增量） */
function buildPrompt(turns: number): LanguageModelV3Prompt {
  const prompt: LanguageModelV3Prompt = [];
  for (let index = 0; index < turns; index++) {
    prompt.push({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: [{ type: 'text', text: `turn-${index}` }],
    });
  }
  return prompt;
}

/** 构造最小调用参数 */
function buildOptions(turns: number): LanguageModelV3CallOptions {
  return { prompt: buildPrompt(turns) } as LanguageModelV3CallOptions;
}

/** 单次请求快照 */
interface CapturedRequest {
  /** 请求鉴权头 */
  authorization: string;
  /** 解析后的请求体 */
  body: Record<string, unknown>;
}

describe('Responses 模型账号回切链状态归属', () => {
  /** 请求快照 */
  let captured: CapturedRequest[];
  /** 下一轮响应 id 队列 */
  let responseIds: string[];
  /** 账号级会话状态清理监听（账号切换回调产物） */
  let resetSpy: jest.SpyInstance;

  const fetchMock = customFetch as unknown as jest.Mock;

  beforeEach(() => {
    clearAuthRotationState();
    captured = [];
    responseIds = [];
    resetSpy = jest.spyOn(sessionStateCore, 'resetAccountScopedProviderSessionRecord');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const rawBody = await request.clone().text();
      captured.push({
        authorization: request.headers.get('authorization') ?? '',
        body: rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {},
      });
      const id = responseIds.shift() ?? 'resp-default';
      return new Response(
        JSON.stringify({ id, model: 'gpt-5', status: 'completed', output_text: 'ok' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
  });

  afterEach(() => {
    resetSpy.mockRestore();
  });

  /** 创建指向官方端点的 Responses 模型（链式续接默认开启） */
  const createModel = () =>
    createOpenAIResponsesLanguageModel({
      modelId: 'gpt-5',
      apiKey: PRIMARY_KEY,
      apiKeys: [PRIMARY_KEY, SIBLING_KEY],
      baseUrl: 'https://api.openai.com/v1',
      provider: PROVIDER,
    });

  it('兄弟账号回切主 Key：第二轮链头归属主 Key 且不携带兄弟账号 previous_response_id', async () => {
    responseIds = ['resp-b', 'resp-a'];
    const model = createModel();
    // info 与模型共用同一鉴权池，用独立选择器预置账户健康状态
    const poolSelector = createAuthRotationSelector(PROVIDER, [PRIMARY_KEY, SIBLING_KEY]);
    poolSelector?.markFailure(PRIMARY_KEY);

    // info 第一轮：主 Key 冷却，选择兄弟账号 B 并成功
    await model.doGenerate(buildOptions(1));
    expect(captured[0]?.authorization).toBe(`Bearer ${SIBLING_KEY}`);
    expect(captured[0]?.body.previous_response_id).toBeUndefined();

    // info 第二轮：主 Key 恢复、兄弟账号 B 冷却，回到主 Key
    poolSelector?.markSuccess(PRIMARY_KEY);
    poolSelector?.markFailure(SIBLING_KEY);
    await model.doGenerate(buildOptions(3));

    expect(captured[1]?.authorization).toBe(`Bearer ${PRIMARY_KEY}`);
    // info 链头必须来自主 Key（主 Key 尚无链头 → 不携带任何 previous_response_id）
    expect(captured[1]?.body.previous_response_id).toBeUndefined();
    expect(captured[1]?.body.previous_response_id).not.toBe('resp-b');
    // info 真实 current（兄弟账号 B）→selected（主 Key A）切换恰发生一次
    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(resetSpy.mock.calls[0]?.[1]).toMatchObject({ previousResponseId: 'resp-b' });
  });

  it('同账号第二轮不触发账号切换回调并沿用本账号链头', async () => {
    responseIds = ['resp-a', 'resp-a2'];
    const model = createModel();

    // info 第一轮：主 Key 正常成功，建立主 Key 链头
    await model.doGenerate(buildOptions(1));
    expect(captured[0]?.authorization).toBe(`Bearer ${PRIMARY_KEY}`);
    expect(captured[0]?.body.previous_response_id).toBeUndefined();

    // info 第二轮：同账号续接，链头仍属主 Key
    await model.doGenerate(buildOptions(3));
    expect(captured[1]?.authorization).toBe(`Bearer ${PRIMARY_KEY}`);
    expect(captured[1]?.body.previous_response_id).toBe('resp-a');
    // info 同账号续接不触发账号切换回调
    expect(resetSpy).not.toHaveBeenCalled();
  });
});
