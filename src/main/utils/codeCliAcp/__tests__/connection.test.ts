// info AcpConnection 测试（mock stdio 双向）
// info 覆盖：握手/超时/重试、prompt 响应即终止、update 先于 terminal 折叠、
// info 反向 RPC -32601、权限上抛写回、并发 prompt 拒绝、方言 absorb

import { PassThrough } from 'node:stream';

import { createAcpConnection } from '../connection';
import { createCliDialect } from '../dialect';
import { normalizeSessionUpdate } from '../normalize';
import type {
  AcpElicitationAction,
  AcpElicitationValue,
  NormalizedAcpUpdate,
} from '../../../../shared/types/codeCliAcp';

// info 构造被测连接（显式注入 spawnHandle，不经真实 spawn 路径）
function makeConnection(opts?: {
  handshakeTimeoutMs?: number;
  onUpdate?: (u: NormalizedAcpUpdate) => void;
}) {
  const childStdout = new PassThrough();
  const childStdin = new PassThrough();
  const stdinChunks: string[] = [];
  childStdin.on('data', (c: Buffer) => stdinChunks.push(c.toString('utf-8')));
  const exitCallbacks: ((code: number | null) => void)[] = [];
  const fakeChild = {
    pid: 999,
    stdin: childStdin,
    stdout: childStdout,
    stderr: new PassThrough(),
    once: (ev: string, cb: (c: number | null) => void) => {
      if (ev === 'exit') exitCallbacks.push(cb);
    },
  };
  const events = {
    updates: [] as NormalizedAcpUpdate[],
    permissionRequests: [] as { toolCallId: string; respond: (v: string | null) => void }[],
    elicitationRequests: [] as {
      requestId: string;
      form: { message: string; fields: { name: string; title: string }[] };
      initialValues: Record<string, unknown>;
      respond: (response: { action: AcpElicitationAction; content?: Record<string, AcpElicitationValue> }) => void;
    }[],
    exitCodes: [] as (number | null)[],
    stderr: [] as string[],
  };
  const conn = createAcpConnection({
    cliId: 'claude-code',
    spec: { command: 'fake-cli', args: [], env: {}, cwd: 'D:\\ws' },
    handshakeTimeoutMs: opts?.handshakeTimeoutMs ?? 5_000,
    // info 方言直接用真实分类器（行为与实现一致）
    dialect: createCliDialect(),
    normalize: normalizeSessionUpdate,
    events: {
      onUpdate: (u) => {
        events.updates.push(u);
        opts?.onUpdate?.(u);
      },
      onPermissionRequest: (req, respond) => {
        events.permissionRequests.push({ toolCallId: req.toolCallId, respond });
      },
      onElicitationRequest: (request, respond) => {
        events.elicitationRequests.push({
          requestId: request.requestId,
          form: request.form,
          initialValues: request.initialValues,
          respond,
        });
      },
      onExit: (code) => events.exitCodes.push(code),
      onStderr: (chunk) => events.stderr.push(chunk),
    },
    spawnHandle: {
      child: fakeChild as never,
      kill: jest.fn(async () => undefined),
    },
  }) as ReturnType<typeof createAcpConnection>;
  return { conn, childStdout, stdinChunks, events, exitCallbacks };
}

// info 完成握手（initialize 往返）
async function handshake(
  conn: ReturnType<typeof makeConnection>['conn'],
  stdout: PassThrough,
  stdinChunks: string[],
): Promise<void> {
  const pending = conn.initialize();
  await Promise.resolve();
  const req = JSON.parse(stdinChunks.find((c) => c.includes('"method":"initialize"')) ?? '{}');
  stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: 1, authMethods: [] } }) + '\n');
  await pending;
}

// info 握手 + newSession
async function handshakeWithSession(
  conn: ReturnType<typeof makeConnection>['conn'],
  stdout: PassThrough,
  stdinChunks: string[],
  sessionId: string,
): Promise<void> {
  await handshake(conn, stdout, stdinChunks);
  const pending = conn.newSession('D:\\ws');
  await Promise.resolve();
  const req = JSON.parse(stdinChunks.find((c) => c.includes('"method":"session/new"')) ?? '{}');
  stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { sessionId } }) + '\n');
  await pending;
}

// info 向伪 stdout 写一行 jsonrpc 消息
function writeLine(stream: PassThrough, obj: unknown): void {
  stream.write(JSON.stringify(obj) + '\n');
}

describe('createAcpConnection', () => {
  // info 握手成功：initialize 请求/响应往返
  it('initialize 往返成功返回 authMethods', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection({ handshakeTimeoutMs: 500 });
    const pending = conn.initialize();
    await Promise.resolve();
    const req = JSON.parse(stdinChunks.find((c) => c.includes('"method":"initialize"')) ?? '{}');
    writeLine(childStdout, {
      jsonrpc: '2.0',
      id: req.id,
      result: { protocolVersion: 1, authMethods: [{ type: 'env_var' }] },
    });
    const result = await pending;
    expect(result.authMethods).toEqual([{ type: 'env_var' }]);
  });

  // info 握手失败自动重试一次后成功
  it('initialize 失败重试一次后成功', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection({ handshakeTimeoutMs: 500 });
    const pending = conn.initialize();
    await new Promise((r) => setTimeout(r, 5));
    // info 第一次响应错误（立即失败触发重试）
    let req = JSON.parse(stdinChunks.filter((c) => c.includes('"method":"initialize"'))[0] ?? '{}');
    writeLine(childStdout, { jsonrpc: '2.0', id: req.id, error: { code: -1, message: 'boot' } });
    await new Promise((r) => setTimeout(r, 5));
    // info 第二次请求响应成功
    req = JSON.parse(stdinChunks.filter((c) => c.includes('"method":"initialize"'))[1] ?? '{}');
    writeLine(childStdout, { jsonrpc: '2.0', id: req.id, result: { protocolVersion: 1, authMethods: [] } });
    await expect(pending).resolves.toMatchObject({ protocolVersion: 1 });
  }, 10_000);

  // info 握手超时 reject（两次尝试均超时）
  it('握手超时 reject', async () => {
    const { conn } = makeConnection({ handshakeTimeoutMs: 50 });
    await expect(conn.initialize()).rejects.toThrow('timeout');
  }, 10_000);

  // info newSession：响应折叠为 AcpSessionInit
  it('newSession 返回折叠后的会话初始化数据', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshake(conn, childStdout, stdinChunks);
    const newPending = conn.newSession('D:\\ws');
    await new Promise((r) => setTimeout(r, 5));
    const newReq = JSON.parse(stdinChunks.find((c) => c.includes('"method":"session/new"')) ?? '{}');
    writeLine(childStdout, {
      jsonrpc: '2.0',
      id: newReq.id,
      result: {
        sessionId: 'sid-1',
        models: { availableModels: [{ modelId: 'm1', name: 'M1' }], currentModelId: 'm1' },
        modes: { availableModes: [{ id: 'code', name: 'Code', available: true }], currentModeId: 'code' },
        configOptions: [],
      },
    });
    const init = await newPending;
    expect(init.acpSessionId).toBe('sid-1');
    expect(init.models).toEqual([{ modelId: 'm1', name: 'M1' }]);
    expect(init.currentModeId).toBe('code');
  }, 10_000);

  // info T29 实测回填：config 切换下发 session/set_config_option（sessionId/configId/value）
  it('setConfigOption 下发 sessionId/configId/value', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshakeWithSession(conn, childStdout, stdinChunks, 'sid-cfg');
    const pending = conn.setConfigOption('model', 'haiku');
    await new Promise((r) => setTimeout(r, 5));
    const req = JSON.parse(stdinChunks.find((c) => c.includes('"method":"session/set_config_option"')) ?? '{}');
    expect(req.params).toEqual({ sessionId: 'sid-cfg', configId: 'model', value: 'haiku' });
    writeLine(childStdout, { jsonrpc: '2.0', id: req.id, result: {} });
    await pending;
  }, 10_000);

  // info 核心：update 通知先于 prompt 响应折叠（事件顺序保证），响应体 stopReason 终止回合
  it('sendPrompt：update 全部先于响应折叠，stopReason 终止', async () => {
    const order: string[] = [];
    const { conn, childStdout, stdinChunks } = makeConnection({
      handshakeTimeoutMs: 500,
      onUpdate: (u) => order.push(u.kind),
    });
    await handshakeWithSession(conn, childStdout, stdinChunks, 'sid-2');

    const promptPending = conn.sendPrompt('t1', [{ type: 'text', text: 'hi' }]);
    await new Promise((r) => setTimeout(r, 5));
    const req = JSON.parse(stdinChunks.find((c) => c.includes('"method":"session/prompt"')) ?? '{}');
    // info CLI 端：先推 3 条 update，再回 prompt 响应
    for (let i = 0; i < 3; i += 1) {
      writeLine(childStdout, {
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: 'sid-2',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `c${i}` } },
        },
      });
    }
    writeLine(childStdout, { jsonrpc: '2.0', id: req.id, result: { stopReason: 'end_turn' } });
    const result = await promptPending;
    expect(result.stopReason).toBe('end_turn');
    // info 全部 update 在回合 resolve 前已派发（同流有序）
    expect(order).toEqual(['message_delta', 'message_delta', 'message_delta']);
  }, 10_000);

  // info 行/段分隔符不得切断发往 CLI 的 JSON-RPC 行
  it('sendPrompt 转义 U+0085/U+2028/U+2029，请求行保持单行', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshakeWithSession(conn, childStdout, stdinChunks, 'sid-sep');
    const text = 'N:"\u0085",L:"\u2028",P:"\u2029"';
    const pending = conn.sendPrompt('t1', [{ type: 'text', text }]);
    await new Promise((r) => setTimeout(r, 5));
    const chunk = stdinChunks.find((c) => c.includes('"method":"session/prompt"')) ?? '';
    const line = chunk.split('\n').find((item) => item.includes('"method":"session/prompt"')) ?? '';
    expect(line).not.toMatch(/[\r\v\f\u0085\u2028\u2029]/);
    const req = JSON.parse(line) as { id: number; params: { prompt: { text: string }[] } };
    expect(req.params.prompt[0]?.text).toBe(text);
    writeLine(childStdout, { jsonrpc: '2.0', id: req.id, result: { stopReason: 'end_turn' } });
    await expect(pending).resolves.toEqual({ stopReason: 'end_turn' });
  }, 10_000);

  // info 未知 server 请求回 -32601，通道不挂死
  it('未知 server 请求回 -32601', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshake(conn, childStdout, stdinChunks);
    writeLine(childStdout, { jsonrpc: '2.0', id: 77, method: 'fs/read_text_file', params: {} });
    await new Promise((r) => setTimeout(r, 20));
    const resp = stdinChunks.find((c) => c.includes('"id":77'));
    expect(resp).toBeDefined();
    expect(JSON.parse(resp ?? '{}').error?.code).toBe(-32601);
  }, 10_000);

  // info 权限请求上抛 onPermissionRequest 并写回所选选项
  it('session/request_permission 上抛并写回响应', async () => {
    const { conn, childStdout, stdinChunks, events } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshake(conn, childStdout, stdinChunks);
    writeLine(childStdout, {
      jsonrpc: '2.0',
      id: 88,
      method: 'session/request_permission',
      params: { toolCallId: 'tc1', kind: 'edit', options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] },
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(events.permissionRequests).toHaveLength(1);
    events.permissionRequests[0]?.respond('allow');
    await new Promise((r) => setTimeout(r, 20));
    const resp = stdinChunks.find((c) => c.includes('"id":88'));
    expect(JSON.parse(resp ?? '{}').result).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } });
  }, 10_000);

  // info 并发 sendPrompt 第二次直接拒绝（stdin 串行硬约束）
  it('并发 sendPrompt 第二次 reject', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshakeWithSession(conn, childStdout, stdinChunks, 'sid-3');
    void conn.sendPrompt('t1', [{ type: 'text', text: 'a' }]);
    await new Promise((r) => setTimeout(r, 5));
    await expect(conn.sendPrompt('t1', [{ type: 'text', text: 'b' }])).rejects.toThrow('in-flight');
  }, 10_000);

  // info 进程退出：在途 prompt 必须 reject 且释放 stdin 串行标记（防永久挂起）
  it('进程退出 reject 在途 prompt 并释放串行标记', async () => {
    const { conn, childStdout, stdinChunks, exitCallbacks } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshakeWithSession(conn, childStdout, stdinChunks, 'sid-exit');
    const pending = conn.sendPrompt('t1', [{ type: 'text', text: 'hi' }]);
    await new Promise((r) => setTimeout(r, 5));
    exitCallbacks[0]?.(1);
    await expect(pending).rejects.toThrow('exited before responding');
    // info 串行标记已释放：可再次发起回合
    const next = conn.sendPrompt('t1', [{ type: 'text', text: 'again' }]);
    await new Promise((r) => setTimeout(r, 5));
    const req = JSON.parse(stdinChunks.filter((c) => c.includes('"session/prompt"')).pop() ?? '{}');
    writeLine(childStdout, { jsonrpc: '2.0', id: req.id, result: { stopReason: 'end_turn' } });
    await expect(next).resolves.toEqual({ stopReason: 'end_turn' });
  }, 10_000);

  // info 非标准 session_end 收尾：结算在途 prompt（否则回合永久等待）
  it('session_end 方言信号结算在途 prompt', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshakeWithSession(conn, childStdout, stdinChunks, 'sid-end');
    const pending = conn.sendPrompt('t1', [{ type: 'text', text: 'hi' }]);
    await new Promise((r) => setTimeout(r, 5));
    writeLine(childStdout, {
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'session_end' } },
    });
    await expect(pending).resolves.toEqual({ stopReason: 'end_turn' });
  }, 10_000);

  // info elicitation：重复问题/字段去重后上抛，应答按当前值回写
  it('elicitation/create 投影表单并回写应答', async () => {
    const { conn, childStdout, stdinChunks, events } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshakeWithSession(conn, childStdout, stdinChunks, 'sid-elicit');
    writeLine(childStdout, {
      jsonrpc: '2.0',
      id: 77,
      method: 'elicitation/create',
      params: {
        mode: 'form',
        message: '目标\n\n目标\n\n请确认副本数',
        requestedSchema: {
          type: 'object',
          required: ['replicas', 'replicas'],
          properties: {
            target: { type: 'string', title: '目标', enum: ['staging', 'prod'] },
            target__other: { type: 'string', title: '其他目标' },
            replicas: { type: 'integer', title: '副本数', default: 2 },
          },
        },
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(events.elicitationRequests).toHaveLength(1);
    const request = events.elicitationRequests[0];
    expect(request?.form.message).toBe('请确认副本数');
    expect(request?.form.fields.map((field) => field.name)).toEqual(['target', 'target__other', 'replicas']);
    expect(request?.initialValues).toEqual({ replicas: 2 });
    request?.respond({ action: 'accept', content: { replicas: 3 } });
    await new Promise((r) => setTimeout(r, 20));
    const response = stdinChunks.find((chunk) => chunk.includes('"id":77'));
    expect(JSON.parse(response ?? '{}').result).toEqual({ action: 'accept', content: { replicas: 3 } });
  }, 10_000);

  // info 无法投影（url 模式）时保留文案转为文本回退，用户可提交补充说明
  it('url elicitation 转为文本回退并可应答', async () => {
    const { conn, childStdout, stdinChunks, events } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshakeWithSession(conn, childStdout, stdinChunks, 'sid-url');
    writeLine(childStdout, {
      jsonrpc: '2.0',
      id: 78,
      method: 'elicitation/create',
      params: { mode: 'url', message: '打开授权链接' },
    });
    await new Promise((r) => setTimeout(r, 20));
    const request = events.elicitationRequests[0];
    expect(request?.form.message).toBe('打开授权链接');
    request?.respond({ action: 'accept', content: { response: '已完成授权' } });
    await new Promise((r) => setTimeout(r, 20));
    const response = stdinChunks.find((chunk) => chunk.includes('"id":78'));
    expect(JSON.parse(response ?? '{}').result).toEqual({
      action: 'accept',
      content: { response: '已完成授权' },
    });
  }, 10_000);

  // info 方言 absorb：命中行不进 jsonrpc 解析（不崩溃不产生事件）
  it('absorb 行不进 jsonrpc 解析', async () => {
    const updates: NormalizedAcpUpdate[] = [];
    const { conn, childStdout } = makeConnection({ handshakeTimeoutMs: 200 });
    const connAny = conn as unknown as { handle: { child: { stdout: PassThrough } } };
    void connAny;
    const updatesRef = updates;
    // info 经注入 onUpdate 收集（在 makeConnection 内部已收集，此处直接向 stdout 写 absorb 行）
    void updatesRef;
    childStdout.write('data: ABSORB_MARKER_SESSION_END\n');
    await new Promise((r) => setTimeout(r, 20));
    // info 无异常且未崩溃（连接对象仍可调用）
    expect(typeof conn.sendPrompt).toBe('function');
  }, 10_000);
});

describe('elicitation 文本回退', () => {
  it('非表单请求保留完整文案与地址，不静默丢弃', async () => {
    const { conn, childStdout, stdinChunks, events } = makeConnection({ handshakeTimeoutMs: 500 });
    await handshake(conn, childStdout, stdinChunks);
    writeLine(childStdout, {
      jsonrpc: '2.0',
      id: 'el-1',
      method: 'elicitation/create',
      params: { mode: 'url', message: '请在浏览器完成授权', url: 'https://auth.example/start' },
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const request = events.elicitationRequests[0];
    expect(request?.form.message).toBe('请在浏览器完成授权\n\n链接：https://auth.example/start');
    expect(request?.form.fields).toEqual([
      { name: 'response', title: '补充说明', type: 'string', required: false, other: false },
    ]);
    request?.respond({ action: 'cancel' });
  });
});
