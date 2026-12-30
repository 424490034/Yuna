/**
 * @jest-environment node
 */
/**
 * 官方工具桥测试：列表归一、执行分流、content 转换、附加上下文与结论信号。
 */
// info 图片预处理执行器替身：记录调用并避免单测启动 worker 线程
const mockPreprocessImageOffMain = jest.fn(
  async (_raw: Buffer, _options: unknown): Promise<unknown> => ({
    ok: false,
    kind: 'decode_failed',
    detail: 'unset',
  }),
);

jest.mock('../../../../chat/imagePreprocessWorker', () => ({
  preprocessImageForSendOffMain: (raw: Buffer, options: unknown) =>
    mockPreprocessImageOffMain(raw, options),
}));

import {
  listOfficialAgentTools,
  runOfficialToolCall,
  toOfficialToolModelOutput,
} from '../cordisOfficialToolBridge';
import { bindDshRootContext } from '../dshSessionCompat';

/** 测试根上下文最小结构 */
interface FakeRootContext {
  /** 按服务名返回服务对象 */
  get: (name: string) => unknown;
}

/** 绑定假根上下文 */
function bindRoot(services: Record<string, unknown>): void {
  bindDshRootContext({
    get: (name: string) => services[name],
  } satisfies FakeRootContext);
}

afterEach(() => {
  bindDshRootContext(undefined);
  delete (process.env as Record<string, string | undefined>).ELECTRON_RUN_AS_NODE;
});

describe('listOfficialAgentTools', () => {
  it('归一官方工具列表并跳过非法项', async () => {
    bindRoot({
      tools: {
        getAll: jest.fn(() => [
          {
            name: 'cua_run_code',
            description: '运行程序',
            parameters: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
            deferLoading: true,
          },
          { name: '', description: '空名忽略' },
          { description: '无名称忽略' },
        ]),
      },
    });

    const list = await listOfficialAgentTools({ id: 'scope' });
    expect(list).toEqual([
      {
        name: 'cua_run_code',
        description: '运行程序',
        parameters: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
        deferLoading: true,
      },
    ]);
  });

  it('保留官方并发安全分类器，非 true 与异常均按不安全处理', async () => {
    bindRoot({
      tools: {
        getAll: () => [
          {
            name: 'read',
            description: '读取',
            parameters: { type: 'object', properties: {} },
            isConcurrencySafe: (args: unknown) =>
              (args as { safe?: boolean }).safe === true,
          },
          {
            name: 'broken',
            description: '异常分类器',
            parameters: { type: 'object', properties: {} },
            isConcurrencySafe: () => {
              throw new Error('boom');
            },
          },
          {
            name: 'write',
            description: '无分类器',
            parameters: { type: 'object', properties: {} },
          },
        ],
      },
    });
    const list = await listOfficialAgentTools({ id: 'scope' });
    expect(list[0].isConcurrencySafe?.({ safe: true })).toBe(true);
    expect(list[0].isConcurrencySafe?.({ safe: 'yes' })).toBe(false);
    expect(list[1].isConcurrencySafe?.({})).toBe(false);
    expect(list[2].isConcurrencySafe).toBeUndefined();
  });

  it('参数 schema 非对象或无法序列化时回退空 object schema', async () => {
    const circular: Record<string, unknown> = { type: 'object' };
    circular.properties = circular;
    bindRoot({
      tools: {
        getAll: () => [
          { name: 'a_tool', description: 'a' },
          { name: 'b_tool', description: 'b', parameters: 'invalid' },
          { name: 'c_tool', description: 'c', parameters: circular },
        ],
      },
    });

    const list = await listOfficialAgentTools({ id: 'scope' });
    expect(list.map((item) => item.parameters)).toEqual([
      { type: 'object', properties: {} },
      { type: 'object', properties: {} },
      { type: 'object', properties: {} },
    ]);
  });

  it('scope 入参原样透传官方 getAll（门面对象即 scope key，禁止解包 ctx）', async () => {
    // info 门面对象被 createScope(ctx, key=facade) 登记为 scope key：
    //      官方 getAll 沿 scope 链找根注册表，传解包后的纯 ctx 会取空工具面
    const facade = { id: 'ta-1', ctx: { marker: 'ctx' } };
    const getAll = jest.fn(() => []);
    bindRoot({ tools: { getAll } });
    await listOfficialAgentTools(facade);
    expect(getAll).toHaveBeenCalledWith(facade);
  });

  it('服务缺失或 getAll 抛错时返回空列表', async () => {
    bindDshRootContext(undefined);
    await expect(listOfficialAgentTools({})).resolves.toEqual([]);

    bindRoot({
      tools: {
        getAll: () => {
          throw new Error('no root registry');
        },
      },
    });
    await expect(listOfficialAgentTools({})).resolves.toEqual([]);
  });
});

describe('runOfficialToolCall', () => {
  it('服务不可用时抛出明确错误', async () => {
    bindDshRootContext(undefined);
    await expect(
      runOfficialToolCall({ name: 'cua_run_code', args: {}, callId: 'c1', agent: {} }),
    ).rejects.toThrow('官方工具服务不可用');
  });

  it('文本内容与图片附件转换为模型可见块', async () => {
    const readImage = jest.fn(async () => ({
      ref: { mediaType: 'image/jpeg' },
      data: new Uint8Array([1, 2, 3]),
    }));
    const execute = jest.fn(async () => ({
      results: [
        {
          callId: 'c1',
          result: {
            isError: false,
            content: [
              { type: 'text', text: '第一段' },
              { type: 'image', attachment: { id: 'att-1', mediaType: 'image/png' } },
              { type: 'audio', data: 'x' },
            ],
          },
        },
      ],
    }));
    bindRoot({ tools: { execute }, attachments: { readImage } });

    const outcome = await runOfficialToolCall({
      name: 'cua_run_code',
      args: { code: 'inspect(1)', description: '示例' },
      callId: 'c1',
      agent: { id: 'agent-1' },
    });

    expect(execute).toHaveBeenCalledWith({
      calls: [{ id: 'c1', name: 'cua_run_code', arguments: '{"code":"inspect(1)","description":"示例"}' }],
      agent: { id: 'agent-1' },
    });
    expect(outcome).toEqual({
      isError: false,
      content: [
        { type: 'text', text: '第一段' },
        { type: 'media', data: Buffer.from([1, 2, 3]).toString('base64'), mediaType: 'image/jpeg' },
        { type: 'text', text: '[audio content omitted]' },
      ],
      additionalContextTexts: [],
      concluded: false,
    });
  });

  it('图片附件缺 mediaType 时回退附件引用或 image/png', async () => {
    const readImage = jest.fn(async () => ({ data: new Uint8Array([9]) }));
    bindRoot({
      tools: {
        execute: () => ({
          results: [
            {
              callId: 'c1',
              result: {
                isError: false,
                content: [
                  { type: 'image', attachment: { mediaType: 'image/webp' } },
                  { type: 'image', attachment: {} },
                ],
              },
            },
          ],
        }),
      },
      attachments: { readImage },
    });

    const outcome = await runOfficialToolCall({ name: 't', args: {}, callId: 'c1', agent: {} });
    expect(outcome.content).toEqual([
      { type: 'media', data: Buffer.from([9]).toString('base64'), mediaType: 'image/webp' },
      { type: 'media', data: Buffer.from([9]).toString('base64'), mediaType: 'image/png' },
    ]);
  });

  it('图片附件服务缺失时报错', async () => {
    bindRoot({
      tools: {
        execute: () => ({
          results: [
            {
              callId: 'c1',
              result: { isError: false, content: [{ type: 'image', attachment: { id: 'a' } }] },
            },
          ],
        }),
      },
    });

    await expect(
      runOfficialToolCall({ name: 't', args: {}, callId: 'c1', agent: {} }),
    ).rejects.toThrow('附件服务不可用');
  });

  it('携带 provider 预算身份时对出站超预算媒体块重编码', async () => {
    const readImage = jest.fn(async () => ({
      ref: { mediaType: 'image/png' },
      data: new Uint8Array(786_433),
    }));
    bindRoot({
      tools: {
        execute: () => ({
          results: [
            {
              callId: 'c1',
              result: {
                isError: false,
                content: [{ type: 'image', attachment: { id: 'att-big', mediaType: 'image/png' } }],
              },
            },
          ],
        }),
      },
      attachments: { readImage },
    });
    mockPreprocessImageOffMain.mockClear();
    mockPreprocessImageOffMain.mockResolvedValueOnce({
      ok: true,
      mimeType: 'image/jpeg',
      buffer: Buffer.from([1, 2, 3, 4]),
      width: 8,
      height: 8,
      reencoded: true,
    });
    const providerIdentity = {
      vendorId: 'custom',
      apiProtocol: 'openai-completions',
      baseUrl: 'https://api.example.com/v1',
    };
    const outcome = await runOfficialToolCall({
      name: 'cua_run_code',
      args: {},
      callId: 'c1',
      agent: {},
      providerIdentity,
    });
    expect(mockPreprocessImageOffMain).toHaveBeenCalledTimes(1);
    expect(mockPreprocessImageOffMain.mock.calls[0]?.[1]).toEqual({ providerIdentity });
    expect(outcome.content).toEqual([
      {
        type: 'media',
        data: Buffer.from([1, 2, 3, 4]).toString('base64'),
        mediaType: 'image/jpeg',
      },
    ]);
  });

  it('预算内图片不触发重编码且未携带身份时保持原图', async () => {
    const readImage = jest.fn(async () => ({
      ref: { mediaType: 'image/png' },
      data: new Uint8Array([1, 2, 3]),
    }));
    bindRoot({
      tools: {
        execute: () => ({
          results: [
            {
              callId: 'c1',
              result: {
                isError: false,
                content: [{ type: 'image', attachment: { id: 'att-small', mediaType: 'image/png' } }],
              },
            },
          ],
        }),
      },
      attachments: { readImage },
    });
    mockPreprocessImageOffMain.mockClear();
    const withIdentity = await runOfficialToolCall({
      name: 'cua_run_code',
      args: {},
      callId: 'c1',
      agent: {},
      providerIdentity: {
        vendorId: 'custom',
        apiProtocol: 'openai-completions',
        baseUrl: 'https://api.example.com/v1',
      },
    });
    expect(mockPreprocessImageOffMain).not.toHaveBeenCalled();
    expect(withIdentity.content).toEqual([
      { type: 'media', data: Buffer.from([1, 2, 3]).toString('base64'), mediaType: 'image/png' },
    ]);
  });

  it('失败结果返回错误消息且优先取匹配 callId 的条目', async () => {
    bindRoot({
      tools: {
        execute: () => ({
          results: [
            { callId: 'other', result: { isError: false, content: [] } },
            {
              callId: 'c1',
              result: { isError: true, error: { message: '参数非法' }, content: [{ type: 'text', text: '忽略' }] },
            },
          ],
        }),
      },
    });

    const outcome = await runOfficialToolCall({ name: 't', args: {}, callId: 'c1', agent: {} });
    expect(outcome).toEqual({
      isError: true,
      errorMessage: '参数非法',
      content: [],
      additionalContextTexts: [],
      concluded: false,
    });
  });

  it('失败结果无 error.message 时使用兜底消息', async () => {
    bindRoot({
      tools: {
        execute: () => ({
          results: [{ callId: 'c1', result: { isError: true } }],
        }),
      },
    });

    const outcome = await runOfficialToolCall({ name: 'demo_tool', args: {}, callId: 'c1', agent: {} });
    expect(outcome.isError).toBe(true);
    expect(outcome.errorMessage).toBe('工具 "demo_tool" 执行失败');
  });

  it('结果缺失时抛错', async () => {
    bindRoot({ tools: { execute: () => ({ results: [] }) } });
    await expect(
      runOfficialToolCall({ name: 'demo_tool', args: {}, callId: 'c1', agent: {} }),
    ).rejects.toThrow('未返回执行结果');
  });

  it('提取附加上下文文本与 concluded 信号', async () => {
    bindRoot({
      tools: {
        execute: () => ({
          results: [{ callId: 'c1', result: { isError: false, content: [], concludesTurn: true } }],
          additionalContexts: [
            '纯文本上下文',
            { content: '消息 content 字符串' },
            {
              content: [
                { type: 'text', text: '片段一' },
                { type: 'image' },
                '字符串片段',
              ],
            },
            { content: [{ type: 'text', text: '   ' }] },
          ],
          concluded: true,
        }),
      },
    });

    const outcome = await runOfficialToolCall({ name: 't', args: {}, callId: 'c1', agent: {} });
    expect(outcome.additionalContextTexts).toEqual([
      '纯文本上下文',
      '消息 content 字符串',
      '片段一\n[image omitted]\n字符串片段',
    ]);
    expect(outcome.concluded).toBe(true);
  });

  it('result.concludesTurn 单独为真时同样置位 concluded', async () => {
    bindRoot({
      tools: {
        execute: () => ({
          results: [{ callId: 'c1', result: { isError: false, content: [], concludesTurn: true } }],
        }),
      },
    });
    const outcome = await runOfficialToolCall({ name: 't', args: {}, callId: 'c1', agent: {} });
    expect(outcome.concluded).toBe(true);
  });
});

describe('toOfficialToolModelOutput', () => {
  it('content 包装输出原样返回', () => {
    const output = { type: 'content', value: [{ type: 'text', text: 'ok' }] };
    expect(toOfficialToolModelOutput(output)).toBe(output);
  });

  it('字符串输出包装为 text', () => {
    expect(toOfficialToolModelOutput('hello')).toEqual({ type: 'text', value: 'hello' });
  });

  it('其他输出 JSON 序列化后包装为 text', () => {
    expect(toOfficialToolModelOutput({ ok: true })).toEqual({ type: 'text', value: '{"ok":true}' });
    expect(toOfficialToolModelOutput(undefined)).toEqual({ type: 'text', value: 'null' });
  });
});
