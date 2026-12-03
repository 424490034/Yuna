/**
 * @jest-environment node
 */
// info MRTR 输入请求解析与自动补答闭环的纯核心测试

import {
  McpInputRoundLimitError,
  McpMalformedInputRequiredError,
  McpUnsupportedInputError,
  MCP_MAX_INPUT_ROUNDS,
  buildInputRetryParams,
  parseInputRequests,
  requestWithInputs,
  type McpMrtrRequester,
} from '../mcpMrtrCore';
import type { McpInputResolver } from '../types';

// info 构造固定应答的 requester，并记录每次收到的参数
function makeRequester(
  results: Array<Record<string, unknown>>,
): { requester: McpMrtrRequester; calls: Array<{ method: string; params: Record<string, unknown> }> } {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const requester: McpMrtrRequester = {
    async request(method, params) {
      calls.push({ method, params });
      const next = results.shift();
      if (!next) throw new Error('no prepared result');
      return next;
    },
  };
  return { requester, calls };
}

describe('parseInputRequests', () => {
  it('解析以 key 索引的对象形式', () => {
    const entries = parseInputRequests({
      root: { method: 'roots/list', params: {} },
      form: { method: 'elicitation/create', params: { message: 'hi' } },
    });
    expect(entries.map((entry) => entry.key)).toEqual(['root', 'form']);
    expect(entries[1]?.method).toBe('elicitation/create');
  });

  it('解析带 key 字段的数组形式并跳过非法项', () => {
    const entries = parseInputRequests([
      { key: 'a', method: 'roots/list' },
      { key: 'b' },
      { method: 'elicitation/create' },
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual({ key: 'a', method: 'roots/list', params: undefined });
  });

  it('非对象输入返回空数组', () => {
    expect(parseInputRequests(undefined)).toEqual([]);
    expect(parseInputRequests('x')).toEqual([]);
  });
});

describe('requestWithInputs', () => {
  it('roots/list 请求自动用本地 roots 补答后重试成功', async () => {
    const { requester, calls } = makeRequester([
      { resultType: 'input_required', inputRequests: { r: { method: 'roots/list', params: {} } } },
      { resultType: 'complete', content: [{ type: 'text', text: 'ok' }] },
    ]);
    const resolver: McpInputResolver = { roots: () => [{ uri: 'file:///workspace' }] };

    const result = await requestWithInputs({
      requester,
      method: 'tools/call',
      baseParams: { name: 'echo', arguments: {} },
      resolveInput: resolver,
      serverName: 'demo',
      serverId: 'demo-1',
    });

    expect(result.resultType).toBe('complete');
    expect(calls).toHaveLength(2);
    expect(calls[1]?.params.inputResponses).toEqual({ r: { roots: [{ uri: 'file:///workspace' }] } });
  });

  it('elicitation/create 交给注入的 handler 并回传 accept 结果', async () => {
    const { requester, calls } = makeRequester([
      {
        resultType: 'input_required',
        inputRequests: {
          form: {
            method: 'elicitation/create',
            params: { message: '请输入', requestedSchema: { type: 'object', properties: {} } },
          },
        },
      },
      { resultType: 'complete', content: [] },
    ]);
    const resolver: McpInputResolver = {
      elicit: async () => ({ action: 'accept', content: { name: 'yuna' } }),
    };

    const result = await requestWithInputs({
      requester,
      method: 'tools/call',
      baseParams: { name: 'echo', arguments: {} },
      resolveInput: resolver,
      serverName: 'demo',
      serverId: 'demo-1',
    });

    expect(result.resultType).toBe('complete');
    expect(calls[1]?.params.inputResponses).toEqual({
      form: { action: 'accept', content: { name: 'yuna' } },
    });
  });

  it('声明 elicitation 能力时请求携带 eliciting 客户端能力', async () => {
    const { requester, calls } = makeRequester([{ resultType: 'complete', content: [] }]);
    await requestWithInputs({
      requester,
      method: 'tools/call',
      baseParams: { name: 'echo', arguments: {} },
      resolveInput: { elicit: async () => ({ action: 'decline' }) },
      serverName: 'demo',
      serverId: 'demo-1',
    });
    const meta = calls[0]?.params._meta as Record<string, unknown>;
    const capabilities = meta['io.modelcontextprotocol/clientCapabilities'] as Record<string, unknown>;
    expect(capabilities).toHaveProperty('elicitation');
  });

  it('无 elicit handler 时遇到 elicitation/create 抛不支持错误', async () => {
    const { requester } = makeRequester([
      {
        resultType: 'input_required',
        inputRequests: { form: { method: 'elicitation/create', params: {} } },
      },
    ]);
    await expect(
      requestWithInputs({
        requester,
        method: 'tools/call',
        baseParams: { name: 'echo', arguments: {} },
        serverName: 'demo',
        serverId: 'demo-1',
      }),
    ).rejects.toBeInstanceOf(McpUnsupportedInputError);
  });

  it('无 roots 解析器时遇到 roots/list 抛不支持错误，不静默返回空 roots', async () => {
    const { requester, calls } = makeRequester([
      {
        resultType: 'input_required',
        inputRequests: { roots: { method: 'roots/list', params: {} } },
      },
    ]);
    await expect(
      requestWithInputs({
        requester,
        method: 'tools/call',
        baseParams: { name: 'echo', arguments: {} },
        serverName: 'demo',
        serverId: 'demo-1',
      }),
    ).rejects.toBeInstanceOf(McpUnsupportedInputError);
    // info 未补答即失败，只发起一次请求
    expect(calls).toHaveLength(1);
  });

  it('input_required 既无输入请求也无请求状态时抛格式错误', async () => {
    const { requester } = makeRequester([{ resultType: 'input_required' }]);
    await expect(
      requestWithInputs({
        requester,
        method: 'tools/call',
        baseParams: { name: 'echo', arguments: {} },
        serverName: 'demo',
        serverId: 'demo-1',
      }),
    ).rejects.toBeInstanceOf(McpMalformedInputRequiredError);
  });

  it('持续 input_required 超过轮次上限时抛轮次错误', async () => {
    const results = Array.from({ length: MCP_MAX_INPUT_ROUNDS + 1 }, () => ({
      resultType: 'input_required',
      inputRequests: { r: { method: 'roots/list', params: {} } },
    }));
    const { requester } = makeRequester(results);
    await expect(
      requestWithInputs({
        requester,
        method: 'tools/call',
        baseParams: { name: 'echo', arguments: {} },
        resolveInput: { roots: () => [] },
        serverName: 'demo',
        serverId: 'demo-1',
      }),
    ).rejects.toBeInstanceOf(McpInputRoundLimitError);
  });
});

describe('buildInputRetryParams', () => {
  it('保留原始参数并附加 inputResponses 与 requestState', () => {
    const params = buildInputRetryParams({ name: 'echo', arguments: { a: 1 } }, 'state-1', {
      r: { roots: [] },
    });
    expect(params).toMatchObject({
      name: 'echo',
      arguments: { a: 1 },
      requestState: 'state-1',
      inputResponses: { r: { roots: [] } },
    });
  });

  it('无请求状态时不写入 requestState', () => {
    const params = buildInputRetryParams({ uri: 'file:///a' }, undefined, {});
    expect(Object.hasOwn(params, 'requestState')).toBe(false);
  });
});
