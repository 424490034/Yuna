// info OpenAI Responses 适配器单测：扁平工具结构解析与非法项容错
import { OpenAIResponsesAdapter } from '../OpenAIResponsesAdapter';

describe('OpenAIResponsesAdapter.parseRequest', () => {
  // info Responses API 工具为扁平结构（name/parameters 在顶层），此前按 Chat 嵌套读取会抛 undefined.name
  it('解析 Responses 扁平 tools 不抛错并正确映射', () => {
    const adapter = new OpenAIResponsesAdapter();
    const result = adapter.parseRequest({
      model: 'provider:gpt-4o',
      input: 'hi',
      tools: [
        {
          type: 'function',
          name: 'get_weather',
          description: 'weather',
          parameters: { type: 'object', properties: {} },
        },
      ],
    });

    expect(result.tools).toEqual([
      {
        name: 'get_weather',
        description: 'weather',
        inputSchema: { type: 'object', properties: {} },
      },
    ]);
  });

  // info 兼容 Chat Completions 的嵌套 function 结构
  it('兼容 Chat 嵌套 tools 结构', () => {
    const adapter = new OpenAIResponsesAdapter();
    const result = adapter.parseRequest({
      model: 'provider:gpt-4o',
      input: 'hi',
      tools: [
        {
          type: 'function',
          function: {
            name: 'search',
            description: 'search',
            parameters: { type: 'object' },
          },
        },
      ],
    });

    expect(result.tools).toEqual([
      {
        name: 'search',
        description: 'search',
        inputSchema: { type: 'object' },
      },
    ]);
  });

  // info 空值/缺名字的非法工具项应跳过，不得抛出异常
  it('跳过非法工具项不抛错', () => {
    const adapter = new OpenAIResponsesAdapter();
    expect(() =>
      adapter.parseRequest({
        model: 'provider:gpt-4o',
        input: 'hi',
        tools: [null, { type: 'function' }, { type: 'other', name: 'x' }],
      }),
    ).not.toThrow();
  });

  // info 数组型 input 混入 function_call 等非消息项时，不得产出无 role 消息
  it('数组 input 混入非消息项时跳过', () => {
    const adapter = new OpenAIResponsesAdapter();
    const result = adapter.parseRequest({
      model: 'provider:gpt-4o',
      input: [
        { type: 'function_call', call_id: 'c1', name: 'f', arguments: '{}' },
        { role: 'user', content: 'hello' },
      ],
    });

    expect(result.messages).toEqual([{ role: 'user', content: 'hello' }]);
  });
});
