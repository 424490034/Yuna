/**
 * Responses 加密推理重放端到端测试：拒绝既有密文 → 剔除重试 → 后续轮次不回放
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
  createOpenAIResponsesLanguageModel,
  resetStaleEncryptedReasoningRegistry,
} from '../nativeResponsesLanguageModel';
import { customFetch } from '../../observability';

/** provider 标识 */
const PROVIDER = 'openai';

/** 服务端拒绝既有密文的文案（网关前缀包裹） */
const REFUSAL =
  'Upstream request failed: [invalid_request_error] reasoning `encrypted_content` was not issued to this caller';

/** 构造含加密推理的历史 */
function stalePrompt(): LanguageModelV3Prompt {
  return [
    { role: 'user', content: [{ type: 'text', text: 'list files' }] },
    {
      role: 'assistant',
      content: [
        {
          type: 'reasoning',
          text: 'need ls',
          providerOptions: {
            anthropic: {
              signature: JSON.stringify({
                type: 'reasoning',
                id: 'rs_dead_1',
                summary: [],
                encrypted_content: 'dead-blob-1',
              }),
            },
          },
        },
        {
          type: 'tool-call',
          toolCallId: 'call_ls',
          toolName: 'bash',
          input: { command: 'ls' },
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call_ls',
          toolName: 'bash',
          output: { type: 'text', value: 'README.md' },
        },
      ],
    },
    { role: 'user', content: [{ type: 'text', text: 'summarize it' }] },
  ];
}

/** 调用参数 */
function buildOptions(prompt: LanguageModelV3Prompt): LanguageModelV3CallOptions {
  return { prompt } as LanguageModelV3CallOptions;
}

/** 拒绝响应 */
function refusalResponse(): Response {
  return new Response(JSON.stringify({ error: { message: REFUSAL, type: 'invalid_request_error' } }), {
    status: 400,
    headers: { 'content-type': 'application/json' },
  });
}

/** 成功响应 */
function successResponse(text = 'Summary.'): Response {
  return new Response(
    JSON.stringify({ id: 'resp_ok', model: 'gpt-5', status: 'completed', output_text: text }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

/** 请求体中的加密推理项 */
function encryptedItems(body: Record<string, unknown>): Array<Record<string, unknown>> {
  const input = body.input;
  if (!Array.isArray(input)) {
    return [];
  }
  return input.filter(
    (item): item is Record<string, unknown> =>
      !!item &&
      typeof item === 'object' &&
      (item as Record<string, unknown>).type === 'reasoning' &&
      typeof (item as Record<string, unknown>).encrypted_content === 'string',
  );
}

describe('Responses 加密推理重放', () => {
  /** 捕获的请求体 */
  let captured: Array<Record<string, unknown>>;
  /** fetch 替身 */
  const fetchMock = customFetch as unknown as jest.Mock;

  /** 构造模型 */
  const createModel = () =>
    createOpenAIResponsesLanguageModel({
      modelId: 'gpt-5',
      apiKey: 'key',
      baseUrl: 'https://api.openai.com/v1',
      provider: PROVIDER,
    });

  beforeEach(() => {
    resetStaleEncryptedReasoningRegistry();
    captured = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const rawBody = await request.clone().text();
      captured.push(rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {});
      return captured.length === 1 ? refusalResponse() : successResponse();
    });
  });

  it('拒绝后剔除密文重试一次，文本与工具历史保持', async () => {
    const result = await createModel().doGenerate(buildOptions(stalePrompt()));

    expect(result.content).toContainEqual(expect.objectContaining({ type: 'text', text: 'Summary.' }));
    expect(captured).toHaveLength(2);
    expect(encryptedItems(captured[0]).map((item) => item.encrypted_content)).toEqual([
      'dead-blob-1',
    ]);

    const retried = captured[1];
    expect(encryptedItems(retried)).toEqual([]);
    const input = retried.input as Array<Record<string, unknown>>;
    expect(input.filter((item) => item.type === 'function_call').map((item) => item.call_id)).toEqual([
      'call_ls',
    ]);
    expect(
      input.filter((item) => item.type === 'function_call_output').map((item) => item.call_id),
    ).toEqual(['call_ls']);
  });

  it('第二次仍拒绝时明确报错，只重试一次', async () => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => refusalResponse());

    await expect(createModel().doGenerate(buildOptions(stalePrompt()))).rejects.toThrow(
      'was not issued to this caller',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('恢复后的后续轮次不再回放被拒密文', async () => {
    await createModel().doGenerate(buildOptions(stalePrompt()));
    expect(captured).toHaveLength(2);

    captured = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const rawBody = await request.clone().text();
      captured.push(rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {});
      return successResponse('Done.');
    });

    await createModel().doGenerate(buildOptions(stalePrompt()));
    expect(captured).toHaveLength(1);
    expect(encryptedItems(captured[0])).toEqual([]);
  });
});
