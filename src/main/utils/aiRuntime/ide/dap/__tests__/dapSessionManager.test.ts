/**
 * DAP 会话管理器端到端单测（真实子进程 + 完整动作面）
 *
 * @jest-environment node
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DapSessionManager } from '../dapSessionManager';

/** 假适配器：覆盖常用 DAP 请求与事件 */
const FAKE_ADAPTER_SOURCE = String.raw`
let buffer = Buffer.alloc(0);
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const respond = (seq, command, body) => send({ seq: 0, type: 'response', request_seq: seq, success: true, command, body: body || {} });
let stopSeq = 100;
const emitStopped = () => send({ seq: ++stopSeq, type: 'event', event: 'stopped', body: { reason: 'breakpoint', threadId: 1, stackFrames: [{ id: 7, name: 'main', line: 3, column: 1, instructionPointerReference: '0x401000' }] } });
const handle = (m) => {
  if (m.type !== 'request') return;
  switch (m.command) {
    case 'initialize':
      respond(m.seq, m.command, {
        supportsEvaluateForHovers: true,
        supportsModulesRequest: true,
        supportsLoadedSourcesRequest: true,
        supportsDisassembleRequest: true,
        supportsReadMemoryRequest: true,
        supportsWriteMemoryRequest: true,
        supportsDataBreakpoints: true,
        supportsInstructionBreakpoints: true,
        supportsFunctionBreakpoints: true,
        supportsConfigurationDoneRequest: true,
      });
      send({ seq: 0, type: 'event', event: 'initialized' });
      return;
    case 'configurationDone':
      respond(m.seq, m.command);
      emitStopped();
      return;
    case 'setBreakpoints':
      respond(m.seq, m.command, { breakpoints: (m.arguments.breakpoints || []).map((b, i) => ({ id: i + 1, verified: true, line: b.line })) });
      return;
    case 'threads':
      respond(m.seq, m.command, { threads: [{ id: 1, name: 'main' }] });
      return;
    case 'stackTrace':
      respond(m.seq, m.command, { stackFrames: [{ id: 7, name: 'main', line: 3, column: 1, source: { path: 'main.py' } }] });
      return;
    case 'scopes':
      respond(m.seq, m.command, { scopes: [{ name: 'Locals', variablesReference: 100, expensive: false }] });
      return;
    case 'variables':
      respond(m.seq, m.command, { variables: [{ name: 'x', value: '42', variablesReference: 0 }] });
      return;
    case 'evaluate':
      respond(m.seq, m.command, { result: '42', variablesReference: 0 });
      return;
    case 'continue':
    case 'next':
    case 'stepIn':
    case 'stepOut':
    case 'pause':
      respond(m.seq, m.command);
      emitStopped();
      return;
    case 'modules':
      respond(m.seq, m.command, { modules: [{ id: 1, name: 'main' }] });
      return;
    case 'loadedSources':
      respond(m.seq, m.command, { sources: [{ path: 'main.py' }] });
      return;
    case 'disassemble':
      respond(m.seq, m.command, { instructions: [{ address: '0x401000', instruction: 'nop' }] });
      return;
    case 'readMemory':
      respond(m.seq, m.command, { address: '0x401000', data: 'AAEC' });
      return;
    case 'writeMemory':
      respond(m.seq, m.command, { bytesWritten: 2 });
      return;
    case 'dataBreakpointInfo':
      respond(m.seq, m.command, { dataId: 'data-1', name: 'x', accessTypes: ['write'] });
      return;
    case 'emitReverseTerminal':
      send({ seq: ++stopSeq, type: 'request', command: 'runInTerminal', arguments: { args: ['node', '-v'] } });
      respond(m.seq, m.command, { echoed: true });
      return;
    case 'emitContinued':
      respond(m.seq, m.command);
      send({ seq: ++stopSeq, type: 'event', event: 'continued', body: { threadId: 1 } });
      return;
    case 'emitExited':
      respond(m.seq, m.command);
      send({ seq: ++stopSeq, type: 'event', event: 'exited', body: { exitCode: 3 } });
      return;
    case 'emitStopped':
      respond(m.seq, m.command);
      emitStopped();
      return;
    case 'terminate':
    case 'disconnect':
      respond(m.seq, m.command);
      return;
    default:
      respond(m.seq, m.command);
  }
};
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const sep = buffer.indexOf('\r\n\r\n');
    if (sep < 0) break;
    const header = buffer.subarray(0, sep).toString('ascii');
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) break;
    const length = Number(match[1]);
    const start = sep + 4;
    if (buffer.length < start + length) break;
    const body = buffer.subarray(start, start + length).toString('utf8');
    buffer = buffer.subarray(start + length);
    handle(JSON.parse(body));
  }
});
process.stderr.write('adapter-ready\n');
`;

/** 假回连适配器：拨号连接宿主监听端口并按帧收发 DAP 报文 */
const FAKE_DIALBACK_ADAPTER_SOURCE = String.raw`
const net = require('node:net');
const clientAddr = process.argv.find((item) => item.startsWith('--client-addr=')) || '';
const port = Number(clientAddr.split(':')[1]);
const socket = net.connect({ host: '127.0.0.1', port });
let buffer = Buffer.alloc(0);
let seq = 100;
const send = (payload) => {
  const json = JSON.stringify(payload);
  socket.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const respond = (requestSeq, command, body) => send({ seq: 0, type: 'response', request_seq: requestSeq, success: true, command, body: body || {} });
socket.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const sep = buffer.indexOf('\r\n\r\n');
    if (sep < 0) break;
    const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, sep).toString('ascii'));
    if (!match) break;
    const length = Number(match[1]);
    const start = sep + 4;
    if (buffer.length < start + length) break;
    const body = buffer.subarray(start, start + length).toString('utf8');
    buffer = buffer.subarray(start + length);
    const message = JSON.parse(body);
    if (message.type !== 'request') continue;
    const { seq: requestSeq, command } = message;
    if (command === 'initialize') {
      respond(requestSeq, command, { supportsConfigurationDoneRequest: true });
      send({ seq: ++seq, type: 'event', event: 'initialized' });
      continue;
    }
    if (command === 'configurationDone') {
      respond(requestSeq, command);
      send({ seq: ++seq, type: 'event', event: 'stopped', body: { reason: 'entry', threadId: 1 } });
      continue;
    }
    if (command === 'continue') {
      respond(requestSeq, command);
      send({ seq: ++seq, type: 'event', event: 'stopped', body: { reason: 'breakpoint', threadId: 1 } });
      continue;
    }
    respond(requestSeq, command);
  }
});
`;

describe('DapSessionManager', () => {
  let dir: string;
  let script: string;
  let dialbackScript: string;
  let program: string;
  let manager: DapSessionManager;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-manager-'));
    script = path.join(dir, 'fake-adapter.js');
    dialbackScript = path.join(dir, 'dialback-adapter.js');
    program = path.join(dir, 'main.py');
    writeFileSync(script, FAKE_ADAPTER_SOURCE, 'utf8');
    writeFileSync(dialbackScript, FAKE_DIALBACK_ADAPTER_SOURCE, 'utf8');
    writeFileSync(program, 'print(1)\n', 'utf8');
  });

  beforeEach(() => {
    manager = new DapSessionManager();
  });

  afterEach(async () => {
    await manager.terminateAll();
  });

  afterAll(() => {
    // info Windows 下子进程退出后文件句柄可能延迟释放：清理失败不影响测试结论
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // ignore
    }
  });

  /** 启动测试会话 */
  async function launch(): Promise<void> {
    const summary = await manager.launch({
      threadId: 't1',
      program,
      cwd: dir,
      customAdapter: { command: process.execPath, args: [script] },
      timeoutMs: 5000,
      processApproved: true,
    });
    expect(summary.state).toBe('stopped');
  }

  it('launch 后进入断点停止并读取状态', async () => {
    const summary = await manager.launch({
      threadId: 't1',
      program,
      cwd: dir,
      customAdapter: { command: process.execPath, args: [script] },
      timeoutMs: 5000,
      processApproved: true,
    });
    expect(summary.stopReason).toBe('breakpoint');
    expect(summary.frameId).toBe(7);
    expect(summary.instructionPointerReference).toBe('0x401000');
    expect(manager.listSessions()).toHaveLength(1);
    expect(manager.getCapabilities('t1')?.supportsModulesRequest).toBe(true);
  });

  it('断点、线程、栈、作用域、变量与求值', async () => {
    await launch();
    const bp = await manager.setBreakpoint('main.py', 3, 'x > 1', undefined, 't1');
    expect((bp as { breakpoints: unknown[] }).breakpoints).toHaveLength(1);
    const threads = await manager.threads('t1');
    expect((threads as { threads: unknown[] }).threads).toHaveLength(1);
    const stack = await manager.stackTrace(1, 0, 20, 't1');
    expect((stack as { stackFrames: unknown[] }).stackFrames).toHaveLength(1);
    const scopes = await manager.scopes(7, 't1');
    expect((scopes as { scopes: unknown[] }).scopes).toHaveLength(1);
    const variables = await manager.variables(100, 't1');
    expect((variables as { variables: unknown[] }).variables).toHaveLength(1);
    const evaluation = await manager.evaluate('x', 7, 'repl', 't1');
    expect((evaluation as { result: string }).result).toBe('42');
  });

  it('继续、单步与暂停均返回停止状态', async () => {
    await launch();
    const outcomes = [
      ['continue', await manager.continue('t1', 5000)],
      ['step_over', await manager.stepOver('t1', 5000)],
      ['step_in', await manager.stepIn('t1', 5000)],
      ['step_out', await manager.stepOut('t1', 5000)],
    ] as const;
    for (const [name, outcome] of outcomes) {
      expect(`${name}:${outcome.state}:${outcome.timedOut}`).toBe(`${name}:stopped:false`);
      expect(outcome.stopReason).toBe('breakpoint');
    }
    const paused = await manager.pause('t1');
    expect(paused.state).toBe('stopped');
  }, 20_000);

  it('内存、反汇编、模块、源文件与自定义请求', async () => {
    await launch();
    const read = await manager.readMemory('0x401000', 4, 't1');
    expect((read as { data: string }).data).toBe('AAEC');
    const written = await manager.writeMemory('0x401000', 'AAEC', 0, 't1');
    expect((written as { bytesWritten: number }).bytesWritten).toBe(2);
    const disassembly = await manager.disassemble('0x401000', 0, 1, 't1');
    expect((disassembly as { instructions: unknown[] }).instructions).toHaveLength(1);
    const modules = await manager.modules(0, 10, 't1');
    expect((modules as { modules: unknown[] }).modules).toHaveLength(1);
    const sources = await manager.loadedSources('t1');
    expect((sources as { sources: unknown[] }).sources).toHaveLength(1);
    const custom = await manager.customRequest('threads', {}, 't1');
    expect((custom as { threads: unknown[] }).threads).toHaveLength(1);
  });

  it('同一时间只允许一个根调试会话', async () => {
    await launch();
    await expect(
      manager.launch({
        threadId: 't2',
        program,
        cwd: dir,
        customAdapter: { command: process.execPath, args: [script] },
        timeoutMs: 5000,
        processApproved: true,
      }),
    ).rejects.toThrow('仍活跃');
  });

  it('空闲超时会话被回收', async () => {
    await launch();
    const closed = manager.cleanupIdleSessions(Date.now() + 11 * 60 * 1000);
    expect(closed).toBe(1);
    expect(manager.listSessions()).toHaveLength(0);
  });

  it('输出采集与终止清理', async () => {
    await launch();
    const output = manager.getOutput('t1');
    expect(output.text).toContain('adapter-ready');
    await manager.terminate('t1');
    expect(manager.listSessions()).toHaveLength(0);
    expect(manager.getActiveSession('t1')).toBeNull();
  });

  it('reverse 传输经回连套接字启动并可继续调试', async () => {
    const summary = await manager.launch({
      threadId: 't1',
      program,
      cwd: dir,
      customAdapter: { command: process.execPath, args: [dialbackScript], transport: 'reverse' },
      timeoutMs: 5000,
      processApproved: true,
    });
    expect(summary.state).toBe('stopped');
    const outcome = await manager.continue('t1', 5000);
    expect(outcome.state).toBe('stopped');
    expect(outcome.stopReason).toBe('breakpoint');
    await manager.terminate('t1');
  }, 20_000);

  it('反向终端请求经审批门拒绝后会话仍可用', async () => {
    const approvals: Array<{ action: string; summary: string }> = [];
    await manager.launch({
      threadId: 't1',
      program,
      cwd: dir,
      customAdapter: { command: process.execPath, args: [script] },
      timeoutMs: 5000,
      processApproved: true,
      approveReverseRequest: async (request) => {
        approvals.push(request);
        return false;
      },
    });
    const echoed = await manager.customRequest('emitReverseTerminal', {}, 't1');
    expect((echoed as { echoed: boolean }).echoed).toBe(true);
    expect(approvals).toHaveLength(1);
    expect(approvals[0].action).toBe('runInTerminal');
    expect(approvals[0].summary).toContain('node');
    expect(manager.getActiveSession('t1')?.state).toBe('stopped');
  });

  it('无等待者的断点命中事件仍更新会话状态', async () => {
    await launch();
    await manager.customRequest('emitStopped', {}, 't1');
    await new Promise((resolve) => setTimeout(resolve, 80));
    const summary = manager.getActiveSession('t1');
    expect(summary?.state).toBe('stopped');
    expect(summary?.stopReason).toBe('breakpoint');
    expect(summary?.frameId).toBe(7);
  });

  it('continued 事件驱动运行态并清除停止位置', async () => {
    await launch();
    await manager.customRequest('emitContinued', {}, 't1');
    await new Promise((resolve) => setTimeout(resolve, 80));
    const summary = manager.getActiveSession('t1');
    expect(summary?.state).toBe('running');
    expect(summary?.frameId).toBeUndefined();
    expect(summary?.source).toBeUndefined();
  });

  it('exited 事件记录退出码并进入终止态', async () => {
    await launch();
    await manager.customRequest('emitExited', {}, 't1');
    await new Promise((resolve) => setTimeout(resolve, 80));
    const summary = manager.getActiveSession('t1');
    expect(summary?.state).toBe('terminated');
    expect(summary?.exitCode).toBe(3);
  });

  it('暂停在停止态为空操作且步进事件序稳定', async () => {
    await launch();
    const first = await manager.pause('t1');
    const again = await manager.pause('t1');
    expect(first.state).toBe('stopped');
    expect(again.state).toBe('stopped');
    expect(again.stopReason).toBe(first.stopReason);
    const step = await manager.stepIn('t1', 5000);
    expect(`${step.state}:${step.timedOut}`).toBe('stopped:false');
    const paused = await manager.pause('t1');
    expect(paused.state).toBe('stopped');
  }, 20_000);
});
