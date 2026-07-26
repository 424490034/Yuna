// info 请求类型定义测试
// info 覆盖：AiBaseRequest、AiStreamRequest、AiTransportOptions、CallOverrides、ListModelsRequest

import type {
  AiBaseRequest,
  AiStreamRequest,
  AiTransportOptions,
  CallOverrides,
  ListModelsRequest,
} from '../types/requests';

describe('AiTransportOptions', () => {
  // info 接受 headers 字段
  it('should accept headers field', () => {
    const opts: AiTransportOptions = {
      headers: { 'X-Custom': 'val' },
    };
    expect(opts.headers?.['X-Custom']).toBe('val');
  });

  // info 接受 timeout 字段
  it('should accept timeout field', () => {
    const opts: AiTransportOptions = { timeout: 30000 };
    expect(opts.timeout).toBe(30000);
  });

  // info 接受 maxRetries 字段
  it('should accept maxRetries field', () => {
    const opts: AiTransportOptions = { maxRetries: 3 };
    expect(opts.maxRetries).toBe(3);
  });

  // info 空对象合法
  it('should accept empty object', () => {
    const opts: AiTransportOptions = {};
    expect(opts.headers).toBeUndefined();
    expect(opts.timeout).toBeUndefined();
    expect(opts.maxRetries).toBeUndefined();
  });
});

describe('CallOverrides', () => {
  // info 接受采样参数
  it('should accept sampling params', () => {
    const o: CallOverrides = {
      temperature: 0.7,
      maxOutputTokens: 4096,
      topP: 0.9,
      topK: 40,
      stopSequences: ['</end>'],
    };
    expect(o.temperature).toBe(0.7);
    expect(o.maxOutputTokens).toBe(4096);
    expect(o.topP).toBe(0.9);
    expect(o.topK).toBe(40);
    expect(o.stopSequences).toEqual(['</end>']);
  });

  // info 接受 providerOptions
  it('should accept providerOptions', () => {
    const o: CallOverrides = {
      providerOptions: { openai: { reasoning_effort: 'high' } },
    };
    expect(o.providerOptions?.openai).toBeDefined();
  });
});

describe('AiBaseRequest', () => {
  // info 最小请求（无字段）
  it('should accept empty request', () => {
    const req: AiBaseRequest = {};
    expect(req.assistantId).toBeUndefined();
  });

  // info 接受核心字段
  it('should accept core fields', () => {
    const req: AiBaseRequest = {
      assistantId: 'asst-1',
      uniqueModelId: 'openai::gpt-4',
      mcpToolIds: ['t1', 't2'],
      apiKeyOverride: 'sk-xxx',
      reasoningEffort: 'high',
      knowledgeBaseIds: ['kb1'],
    };
    expect(req.assistantId).toBe('asst-1');
    expect(req.uniqueModelId).toBe('openai::gpt-4');
    expect(req.mcpToolIds).toEqual(['t1', 't2']);
    expect(req.apiKeyOverride).toBe('sk-xxx');
    expect(req.reasoningEffort).toBe('high');
    expect(req.knowledgeBaseIds).toEqual(['kb1']);
  });

  // info 接受 requestOptions
  it('should accept requestOptions', () => {
    const req: AiBaseRequest = {
      requestOptions: { timeout: 60000 },
    };
    expect(req.requestOptions?.timeout).toBe(60000);
  });

  // info 接受 callOverrides
  it('should accept callOverrides', () => {
    const req: AiBaseRequest = {
      callOverrides: { temperature: 0.5 },
    };
    expect(req.callOverrides?.temperature).toBe(0.5);
  });
});

describe('AiStreamRequest', () => {
  // info 必须包含 chatId
  it('should require chatId', () => {
    const req: AiStreamRequest = {
      chatId: 'chat-1',
      trigger: 'prompt',
    };
    expect(req.chatId).toBe('chat-1');
  });

  // info 继承 AiBaseRequest 字段
  it('should inherit AiBaseRequest fields', () => {
    const req: AiStreamRequest = {
      chatId: 'chat-1',
      trigger: 'prompt',
      assistantId: 'asst-1',
      messageId: 'msg-1',
    };
    expect(req.assistantId).toBe('asst-1');
    expect(req.messageId).toBe('msg-1');
  });

  // info 接受 runtime 字段
  it('should accept runtime field', () => {
    const req: AiStreamRequest = {
      chatId: 'chat-1',
      trigger: 'prompt',
      runtime: { kind: 'agent-session', sessionId: 's1', turnId: 't1' },
    };
    expect(req.runtime?.kind).toBe('agent-session');
    expect(req.runtime?.sessionId).toBe('s1');
  });
});

describe('ListModelsRequest', () => {
  // info 空对象合法
  it('should accept empty object', () => {
    const req: ListModelsRequest = {};
    expect(req.providerId).toBeUndefined();
  });

  // info 接受 providerId
  it('should accept providerId', () => {
    const req: ListModelsRequest = { providerId: 'openai' };
    expect(req.providerId).toBe('openai');
  });

  // info 接受 throwOnError
  it('should accept throwOnError flag', () => {
    const req: ListModelsRequest = { throwOnError: true };
    expect(req.throwOnError).toBe(true);
  });
});
