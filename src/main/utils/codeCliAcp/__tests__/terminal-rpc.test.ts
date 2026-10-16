// info 委托终端反向 RPC 测试：terminal/create|output|wait_for_exit|kill|release 的响应与错误

import { PassThrough } from 'node:stream';

import { createAcpConnection } from '../connection';
import { createCliDialect } from '../dialect';
import { normalizeSessionUpdate } from '../normalize';
import type { TerminalExit, TerminalProcess } from '../terminal-delegate';
import type { NormalizedAcpUpdate } from '../../../../shared/types/codeCliAcp';

// info 构造被测连接（注入伪终端 spawn，捕获进程句柄）
function makeConnection() {
  const childStdout = new PassThrough();
  const childStdin = new PassThrough();
  const stdinChunks: string[] = [];
  childStdin.on('data', (c: Buffer) => stdinChunks.push(c.toString('utf-8')));
  const fakeChild = {
    pid: 999,
    stdin: childStdin,
    stdout: childStdout,
    stderr: new PassThrough(),
    once: () => undefined,
  };
  const spawned: TerminalProcess[] = [];
  const conn = createAcpConnection({
    cliId: 'claude-code',
    spec: { command: 'fake-cli', args: [], env: {}, cwd: 'D:\\ws' },
    handshakeTimeoutMs: 500,
    dialect: createCliDialect(),
    normalize: normalizeSessionUpdate,
    events: {
      onUpdate: (_u: NormalizedAcpUpdate) => undefined,
      onPermissionRequest: () => undefined,
      onExit: () => undefined,
      onStderr: () => undefined,
    },
    terminalSpawn: () => {
      const proc: TerminalProcess = {
        onOutput: () => undefined,
        onExit: () => undefined,
        kill: jest.fn(),
      };
      spawned.push(proc);
      return proc;
    },
    spawnHandle: { child: fakeChild as never, kill: jest.fn(async () => undefined) },
  });
  return { conn, childStdout, stdinChunks, spawned };
}

// info 完成握手（initialize 用 id=1）
async function handshake(conn: ReturnType<typeof makeConnection>['conn'], stdout: PassThrough, chunks: string[]) {
  const pending = conn.initialize();
  await new Promise((r) => setTimeout(r, 5));
  const req = JSON.parse(chunks.find((c) => c.includes('"method":"initialize"')) ?? '{}');
  stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: 1, authMethods: [] } }) + '\n');
  await pending;
}

// info 写一行 server 请求，返回解析后的响应对象（id 需 ≥101 以免与握手 id 冲突）
async function roundTrip(
  stdout: PassThrough,
  chunks: string[],
  method: string,
  params: unknown,
  id: number,
): Promise<Record<string, unknown>> {
  stdout.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  await new Promise((r) => setTimeout(r, 20));
  const line = chunks.find((c) => c.includes(`"id":${id},`));
  return JSON.parse(line ?? '{}');
}

// info 创建终端并返回分配的 terminalId
async function createTerminal(
  stdout: PassThrough,
  chunks: string[],
  id: number,
): Promise<string> {
  const resp = await roundTrip(stdout, chunks, 'terminal/create', { command: 'echo hi' }, id);
  return (resp.result as { terminalId: string }).terminalId;
}

describe('委托终端反向 RPC', () => {
  it('terminal/create 返回 terminalId 并注册进程', async () => {
    const { conn, childStdout, stdinChunks, spawned } = makeConnection();
    await handshake(conn, childStdout, stdinChunks);
    const resp = await roundTrip(childStdout, stdinChunks, 'terminal/create', { command: 'echo hi' }, 101);
    expect((resp.result as { terminalId: string }).terminalId).toMatch(/^acp-term-\d+$/);
    expect(spawned).toHaveLength(1);
  });

  it('terminal/output/wait_for_exit 返回输出与退出状态', async () => {
    const { conn, childStdout, stdinChunks, spawned } = makeConnection();
    await handshake(conn, childStdout, stdinChunks);
    const terminalId = await createTerminal(childStdout, stdinChunks, 101);
    spawned[0]?.onOutput('hello');
    const out = await roundTrip(childStdout, stdinChunks, 'terminal/output', { terminalId }, 102);
    expect((out.result as { output: string }).output).toBe('hello');
    const exit: TerminalExit = { exitCode: 0, signaled: false };
    spawned[0]?.onExit(exit);
    const waited = await roundTrip(childStdout, stdinChunks, 'terminal/wait_for_exit', { terminalId }, 103);
    expect((waited.result as { exitStatus: TerminalExit }).exitStatus).toEqual(exit);
  });

  it('terminal/kill 与 release 返回空结果', async () => {
    const { conn, childStdout, stdinChunks, spawned } = makeConnection();
    await handshake(conn, childStdout, stdinChunks);
    const terminalId = await createTerminal(childStdout, stdinChunks, 101);
    const killed = await roundTrip(childStdout, stdinChunks, 'terminal/kill', { terminalId }, 102);
    expect(killed.result).toEqual({});
    expect(spawned[0]?.kill).toHaveBeenCalled();
    const released = await roundTrip(childStdout, stdinChunks, 'terminal/release', { terminalId }, 103);
    expect(released.result).toEqual({});
  });

  it('未知 terminalId 的 output 返回内部错误', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection();
    await handshake(conn, childStdout, stdinChunks);
    const resp = await roundTrip(childStdout, stdinChunks, 'terminal/output', { terminalId: 'nope' }, 109);
    expect((resp.error as { code: number }).code).toBe(-32603);
  });

  it('fs 反向请求仍回 -32601（本端不实现）', async () => {
    const { conn, childStdout, stdinChunks } = makeConnection();
    await handshake(conn, childStdout, stdinChunks);
    const resp = await roundTrip(childStdout, stdinChunks, 'fs/read_text_file', {}, 110);
    expect((resp.error as { code: number }).code).toBe(-32601);
  });
});
