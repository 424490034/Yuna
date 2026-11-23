// info ACP 流式治理集成测试：合帧有序派发、跨块大行分帧、stdout 背压、回合超时与取消

import { PassThrough } from 'node:stream';

import { createAcpConnection, type CreateAcpConnectionInput } from '../connection';
import { createCliDialect } from '../dialect';
import { normalizeSessionUpdate } from '../normalize';
import type { NormalizedAcpUpdate } from '../../../../shared/types/codeCliAcp';

// info 构造被测连接（注入伪 stdio，避免真实 spawn）
function makeConnection(opts?: {
  handshakeTimeoutMs?: number;
  updateBatchMs?: number;
  maxPendingUpdates?: number;
  updateHighWater?: number;
  promptTimeoutMs?: number;
  onUpdate?: (update: NormalizedAcpUpdate) => void;
}) {
  const childStdout = new PassThrough();
  const childStdin = new PassThrough();
  const stdinChunks: string[] = [];
  childStdin.on('data', (chunk: Buffer) => stdinChunks.push(chunk.toString('utf-8')));
  const exitCallbacks: ((code: number | null) => void)[] = [];
  const fakeChild = {
    pid: 999,
    stdin: childStdin,
    stdout: childStdout,
    stderr: new PassThrough(),
    once: (event: string, callback: (code: number | null) => void) => {
      if (event === 'exit') {
        exitCallbacks.push(callback);
      }
    },
  };
  const updates: NormalizedAcpUpdate[] = [];
  const exitCodes: (number | null)[] = [];
  const killMock = jest.fn(async () => undefined);
  const connection = createAcpConnection({
    cliId: 'claude-code',
    spec: { command: 'fake-cli', args: [], env: {}, cwd: 'D:\\ws' },
    handshakeTimeoutMs: opts?.handshakeTimeoutMs ?? 5_000,
    dialect: createCliDialect(),
    normalize: normalizeSessionUpdate,
    events: {
      onUpdate: (update) => {
        updates.push(update);
        opts?.onUpdate?.(update);
      },
      onPermissionRequest: () => undefined,
      onExit: (code) => exitCodes.push(code),
      onStderr: () => undefined,
    },
    spawnHandle: {
      child: fakeChild as never,
      kill: killMock,
    },
    ...(opts?.updateBatchMs !== undefined ? { updateBatchMs: opts.updateBatchMs } : {}),
    ...(opts?.maxPendingUpdates !== undefined ? { maxPendingUpdates: opts.maxPendingUpdates } : {}),
    ...(opts?.updateHighWater !== undefined ? { updateHighWater: opts.updateHighWater } : {}),
    ...(opts?.promptTimeoutMs !== undefined ? { promptTimeoutMs: opts.promptTimeoutMs } : {}),
  } satisfies CreateAcpConnectionInput);
  return { connection, childStdout, childStdin, stdinChunks, exitCallbacks, updates, exitCodes, killMock };
}

// info 写一行 jsonrpc
function writeLine(stream: PassThrough, value: unknown): void {
  stream.write(`${JSON.stringify(value)}\n`);
}

// info 构造 session/update 行
function updateLine(text: string): string {
  return `${JSON.stringify({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } },
  })}\n`;
}

// info 完成握手与会话建立
async function establishSession(
  conn: ReturnType<typeof makeConnection>['connection'],
  stdout: PassThrough,
  stdinChunks: string[],
  sessionId: string,
): Promise<void> {
  const initPending = conn.initialize();
  await Promise.resolve();
  const initReq = JSON.parse(stdinChunks.find((chunk) => chunk.includes('"method":"initialize"')) ?? '{}');
  writeLine(stdout, { jsonrpc: '2.0', id: initReq.id, result: { protocolVersion: 1, authMethods: [] } });
  await initPending;
  const newPending = conn.newSession('D:\\ws');
  await Promise.resolve();
  const newReq = JSON.parse(
    stdinChunks.filter((chunk) => chunk.includes('"method":"session/new"')).pop() ?? '{}',
  );
  writeLine(stdout, { jsonrpc: '2.0', id: newReq.id, result: { sessionId } });
  await newPending;
}

// info 等待指定毫秒
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('AcpConnection 流式治理', () => {
  it('合帧派发时严格保持 update 顺序且先于回合终止', async () => {
    const { connection, childStdout, stdinChunks, updates } = makeConnection({
      updateBatchMs: 5,
      maxPendingUpdates: 100,
      updateHighWater: 50,
    });
    await establishSession(connection, childStdout, stdinChunks, 'sid-order');
    const pending = connection.sendPrompt('t1', [{ type: 'text', text: 'hi' }]);
    await delay(5);
    const promptReq = JSON.parse(
      stdinChunks.filter((chunk) => chunk.includes('"method":"session/prompt"')).pop() ?? '{}',
    );
    // info 同一块内先推 4 条 update 再回响应
    childStdout.write(updateLine('a') + updateLine('b') + updateLine('c') + updateLine('d'));
    writeLine(childStdout, { jsonrpc: '2.0', id: promptReq.id, result: { stopReason: 'end_turn' } });
    const result = await pending;
    expect(result.stopReason).toBe('end_turn');
    expect(updates.map((update) => (update.kind === 'message_delta' ? update.text : update.kind))).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  }, 10_000);

  it('跨块大行分帧：单条 update 拆成多块仍完整解析', async () => {
    const { connection, childStdout, stdinChunks, updates } = makeConnection({
      updateBatchMs: 5,
      maxPendingUpdates: 100,
      updateHighWater: 50,
    });
    await establishSession(connection, childStdout, stdinChunks, 'sid-chunk');
    const text = 'x'.repeat(4000);
    const line = updateLine(text);
    // info 逐 7 字符分块写入，覆盖跨块半行拼接
    for (let offset = 0; offset < line.length; offset += 7) {
      childStdout.write(line.slice(offset, offset + 7));
    }
    await delay(40);
    expect(updates).toHaveLength(1);
    const first = updates[0];
    expect(first.kind).toBe('message_delta');
    if (first.kind === 'message_delta') {
      expect(first.text).toBe(text);
    }
  }, 10_000);

  it('update 积压越过高水位时暂停 stdout，冲刷后恢复', async () => {
    const { connection, childStdout, stdinChunks } = makeConnection({
      updateBatchMs: 10,
      maxPendingUpdates: 100,
      updateHighWater: 2,
    });
    await establishSession(connection, childStdout, stdinChunks, 'sid-bp');
    const pauseSpy = jest.spyOn(childStdout, 'pause');
    const resumeSpy = jest.spyOn(childStdout, 'resume');
    childStdout.write(updateLine('a') + updateLine('b') + updateLine('c'));
    await delay(5);
    expect(pauseSpy).toHaveBeenCalled();
    await delay(30);
    expect(resumeSpy).toHaveBeenCalled();
  }, 10_000);

  it('回合超时收敛并释放串行标记，可再次发起回合', async () => {
    const { connection, childStdout, stdinChunks } = makeConnection({
      promptTimeoutMs: 20,
    });
    await establishSession(connection, childStdout, stdinChunks, 'sid-timeout');
    await expect(
      connection.sendPrompt('t1', [{ type: 'text', text: 'first' }]),
    ).rejects.toThrow('timeout');
    // info 串行标记已释放：第二次回合可正常发送并结算
    const next = connection.sendPrompt('t1', [{ type: 'text', text: 'second' }]);
    await delay(5);
    const req = JSON.parse(
      stdinChunks.filter((chunk) => chunk.includes('"method":"session/prompt"')).pop() ?? '{}',
    );
    writeLine(childStdout, { jsonrpc: '2.0', id: req.id, result: { stopReason: 'end_turn' } });
    await expect(next).resolves.toEqual({ stopReason: 'end_turn' });
  }, 10_000);

  it('kill 取消在途回合并收敛', async () => {
    const { connection, childStdout, stdinChunks, killMock } = makeConnection();
    await establishSession(connection, childStdout, stdinChunks, 'sid-kill');
    const pending = connection.sendPrompt('t1', [{ type: 'text', text: 'hi' }]);
    await delay(5);
    await connection.kill();
    await expect(pending).rejects.toThrow('killed');
    expect(killMock).toHaveBeenCalled();
  }, 10_000);
});
