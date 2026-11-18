/**
 * @jest-environment node
 */
// info mcpToolBridgeCore 单测：MCP 工具桥等价层纯核心
// info 覆盖：schema 规整 / 出参三步清洗（意图剥除 + 空占位省略 + URL 换路径）/ 重试判定（恰一次语义）

import {
  MCP_INTENT_FIELD,
  normalizeMcpSchemaForWire,
  prepareOutboundMcpArgs,
  isRetriableMcpConnectionError,
  resolveMcpToolCallRetry,
} from '../mcpToolBridgeCore';

describe('normalizeMcpSchemaForWire', () => {
  it('校验关键字原样保留，description 不改写', () => {
    const schema = {
      type: 'string',
      pattern: '^\\d+$',
      minLength: 1,
      description: 'ID',
    };
    expect(normalizeMcpSchemaForWire(schema)).toEqual(schema);
  });

  it('顶层 $schema 剥除（wire 不接受元字段）', () => {
    expect(normalizeMcpSchemaForWire({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object' }))
      .toEqual({ type: 'object' });
  });

  it('嵌套子 schema 位（properties/items/anyOf 分支）中的 $schema 递归剥除', () => {
    const normalized = normalizeMcpSchemaForWire({
      type: 'object',
      $schema: 'x',
      properties: {
        a: { type: 'string', $schema: 'x' },
        list: { type: 'array', items: { type: 'number', $schema: 'x' } },
      },
      anyOf: [{ type: 'object', $schema: 'x' }],
    }) as Record<string, unknown>;
    expect(normalized.$schema).toBeUndefined();
    const props = normalized.properties as Record<string, Record<string, unknown>>;
    expect(props.a.$schema).toBeUndefined();
    expect((props.list.items as Record<string, unknown>).$schema).toBeUndefined();
    expect((normalized.anyOf as Array<Record<string, unknown>>)[0].$schema).toBeUndefined();
  });

  it('nullable 关键字剥除', () => {
    expect(normalizeMcpSchemaForWire({ type: 'string', nullable: true })).toEqual({ type: 'string' });
  });

  it('properties 里名为 $schema / nullable 的属性保留（map 位是属性名而非关键字）', () => {
    const schema = {
      type: 'object',
      properties: {
        $schema: { type: 'string' },
        nullable: { type: 'boolean' },
      },
      required: ['$schema'],
    };
    expect(normalizeMcpSchemaForWire(schema)).toEqual(schema);
  });

  it('enum/const 载荷原样保留（实例数据不递归改写）', () => {
    const schema = {
      type: 'object',
      enum: [{ $schema: 'x', kind: 1 }],
      properties: { c: { const: { $schema: 'x' } } },
    };
    const normalized = normalizeMcpSchemaForWire(schema) as Record<string, unknown>;
    expect((normalized.enum as Array<Record<string, unknown>>)[0]).toEqual({ $schema: 'x', kind: 1 });
    // info properties 里属性名 c 下的 const 值是实例载荷，保持不动
    expect(((normalized.properties as Record<string, Record<string, unknown>>).c.const as Record<string, unknown>))
      .toEqual({ $schema: 'x' });
  });

  it('循环引用安全（短路为 {}，不死循环）', () => {
    const schema: Record<string, unknown> = { type: 'object' };
    schema.properties = { self: schema };
    const normalized = normalizeMcpSchemaForWire(schema) as Record<string, unknown>;
    expect(normalized.type).toBe('object');
  });

  it('不修改输入对象（返回规整副本）', () => {
    const schema = { type: 'object', $schema: 'x', nullable: true };
    normalizeMcpSchemaForWire(schema);
    expect(schema.$schema).toBe('x');
    expect(schema.nullable).toBe(true);
  });
});

describe('prepareOutboundMcpArgs', () => {
  it('非对象入参归一为空对象', async () => {
    await expect(prepareOutboundMcpArgs({ args: 'oops' })).resolves.toEqual({});
    await expect(prepareOutboundMcpArgs({ args: null })).resolves.toEqual({});
    await expect(prepareOutboundMcpArgs({ args: [1, 2] })).resolves.toEqual({});
  });

  it('习惯性意图字段剥除（schema 未声明 i 时）', async () => {
    const args = { [MCP_INTENT_FIELD]: 'fast', path: '/tmp/a' };
    await expect(prepareOutboundMcpArgs({ args, inputSchema: { type: 'object', properties: { path: { type: 'string' } } } }))
      .resolves.toEqual({ path: '/tmp/a' });
  });

  it('schema 自行声明 i 时保留（真实业务数据不丢）', async () => {
    const args = { [MCP_INTENT_FIELD]: 'x', n: 1 };
    const schema = { type: 'object', properties: { [MCP_INTENT_FIELD]: { type: 'string' } } };
    await expect(prepareOutboundMcpArgs({ args, inputSchema: schema })).resolves.toEqual(args);
  });

  it('嵌套结构里的 i 不剥（只处理顶层习惯性注入）', async () => {
    const args = { outer: { [MCP_INTENT_FIELD]: 'keep' } };
    await expect(prepareOutboundMcpArgs({ args, inputSchema: { type: 'object' } })).resolves.toEqual(args);
  });

  it('可选空占位删除：空串/undefined/空对象（schema 声明但未必填）', async () => {
    const args = { q: '', opt: {}, blank: undefined, real: 'v' };
    const schema = {
      type: 'object',
      properties: { q: { type: 'string' }, opt: { type: 'object' }, blank: { type: 'string' }, real: { type: 'string' } },
    };
    await expect(prepareOutboundMcpArgs({ args, inputSchema: schema })).resolves.toEqual({ real: 'v' });
  });

  it('必填字段的空占位保留（strict server 需要显式实参）', async () => {
    const args = { q: '', n: 1 };
    const schema = {
      type: 'object',
      properties: { q: { type: 'string' }, n: { type: 'number' } },
      required: ['q'],
    };
    await expect(prepareOutboundMcpArgs({ args, inputSchema: schema })).resolves.toEqual({ q: '', n: 1 });
  });

  it('schema 未声明的键原样保留（清洗只针对声明过的可选占位）', async () => {
    const args = { extra: '', keep: 1 };
    const schema = { type: 'object', properties: { keep: { type: 'number' } } };
    await expect(prepareOutboundMcpArgs({ args, inputSchema: schema })).resolves.toEqual({ extra: '', keep: 1 });
  });

  it('file-backed 内部 URL 实参替换为本地路径（递归对象与数组）', async () => {
    const resolveUrl = async (url: string) => (url === 'local://notes/a.md' ? 'D:/ws/notes/a.md' : null);
    const args = {
      file: 'local://notes/a.md',
      list: ['local://notes/a.md', 'keep-me'],
      nested: { inner: 'local://notes/a.md', plain: 'see local://notes/a.md for details' },
    };
    await expect(prepareOutboundMcpArgs({ args, resolveUrl })).resolves.toEqual({
      file: 'D:/ws/notes/a.md',
      list: ['D:/ws/notes/a.md', 'keep-me'],
      nested: { inner: 'D:/ws/notes/a.md', plain: 'see local://notes/a.md for details' },
    });
  });

  it('解析未命中（null）的 URL 原样保留', async () => {
    const resolveUrl = async () => null;
    const args = { file: 'artifact://404' };
    await expect(prepareOutboundMcpArgs({ args, resolveUrl })).resolves.toEqual({ file: 'artifact://404' });
  });

  it('三步串联：剥 i + 省空占位 + URL 换路径一次完成', async () => {
    const args = { [MCP_INTENT_FIELD]: 'i', q: '', file: 'local://a.md' };
    const schema = { type: 'object', properties: { q: { type: 'string' }, file: { type: 'string' } } };
    await expect(
      prepareOutboundMcpArgs({ args, inputSchema: schema, resolveUrl: async () => '/tmp/a.md' }),
    ).resolves.toEqual({ file: '/tmp/a.md' });
  });
});

describe('isRetriableConnectionError', () => {
  it.each([
    ['ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:3000'],
    ['ECONNRESET', 'read ECONNRESET'],
    ['EPIPE', 'write EPIPE'],
    ['ENETUNREACH', 'connect ENETUNREACH'],
    ['EHOSTUNREACH', 'connect EHOSTUNREACH'],
    ['fetch failed', 'fetch failed'],
    ['transport not connected', 'Transport not connected'],
    ['transport closed', 'Transport closed'],
    ['network error', 'Network Error while fetching'],
  ])('网络级/陈旧连接文案命中可重试：%s', (_label, message) => {
    expect(isRetriableMcpConnectionError(new Error(message))).toBe(true);
  });

  it.each(['HTTP 404: session not found', 'HTTP 502: bad gateway', 'HTTP 503: unavailable'])(
    '陈旧会话 HTTP 状态命中可重试：%s',
    (message) => {
      expect(isRetriableMcpConnectionError(new Error(message))).toBe(true);
    },
  );

  it.each([
    ['HTTP 500', 'HTTP 500: internal error'],
    ['HTTP 401', 'HTTP 401: unauthorized'],
    ['超时', 'Request timed out after 60000ms'],
    ['普通业务错误', 'invalid arguments: missing field "q"'],
  ])('非瞬态错误不可重试：%s', (_label, message) => {
    expect(isRetriableMcpConnectionError(new Error(message))).toBe(false);
  });

  it('cause 链上的传输错误仍命中（嵌套包装错误）', () => {
    const wrapped = new Error('call failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:9') });
    expect(isRetriableMcpConnectionError(wrapped)).toBe(true);
  });

  it('非 Error 输入返回 false', () => {
    expect(isRetriableMcpConnectionError('ECONNRESET')).toBe(false);
    expect(isRetriableMcpConnectionError(undefined)).toBe(false);
  });
});

describe('resolveMcpToolCallRetry（恰一次重试判定）', () => {
  it('建连类失败（请求未送达）副作用工具也允许重试', () => {
    const decision = resolveMcpToolCallRetry({ error: new Error('connect ECONNREFUSED'), readonlyTool: false });
    expect(decision.retry).toBe(true);
  });

  it('发送后连接丢失（请求可能已执行）副作用工具不自动重试（防重放）', () => {
    const decision = resolveMcpToolCallRetry({ error: new Error('read ECONNRESET'), readonlyTool: false });
    expect(decision.retry).toBe(false);
  });

  it('发送后连接丢失但工具只读（可安全重取）允许重试', () => {
    const decision = resolveMcpToolCallRetry({ error: new Error('read ECONNRESET'), readonlyTool: true });
    expect(decision.retry).toBe(true);
  });

  it('陈旧会话（HTTP 404）视为请求未送达，副作用工具允许重试', () => {
    const decision = resolveMcpToolCallRetry({ error: new Error('HTTP 404: session gone'), readonlyTool: false });
    expect(decision.retry).toBe(true);
  });

  it('超时不可重试（即便只读）', () => {
    const decision = resolveMcpToolCallRetry({ error: new Error('Request timed out'), readonlyTool: true });
    expect(decision.retry).toBe(false);
  });

  it('非命中模式（业务错误）不重试', () => {
    const decision = resolveMcpToolCallRetry({ error: new Error('invalid arguments'), readonlyTool: true });
    expect(decision.retry).toBe(false);
  });
});
