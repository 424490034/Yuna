/**
 * DAP 断点合帧单测：同轮多断点按文件合并为一次 setBreakpoints
 *
 * @jest-environment node
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DapSessionManager } from '../dapSessionManager';

/** 假适配器：记录每次 setBreakpoints 的序号与行号，并通过 output 事件暴露 */
const FAKE_ADAPTER_SOURCE = String.raw`
let buffer = Buffer.alloc(0);
let setCallCount = 0;
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const respond = (seq, command, body) => send({ seq: 0, type: 'response', request_seq: seq, success: true, command, body: body || {} });
const emitStopped = () => send({ seq: 90, type: 'event', event: 'stopped', body: { reason: 'breakpoint', threadId: 1, stackFrames: [{ id: 7, name: 'main', line: 3, column: 1 }] } });
const handle = (m) => {
  if (m.type !== 'request') return;
  switch (m.command) {
    case 'initialize':
      respond(m.seq, m.command, { supportsConfigurationDoneRequest: true });
      send({ seq: 1, type: 'event', event: 'initialized' });
      return;
    case 'configurationDone':
      respond(m.seq, m.command);
      emitStopped();
      return;
    case 'setBreakpoints': {
      setCallCount += 1;
      const lines = (m.arguments.breakpoints || []).map((item) => item.line);
      send({ seq: 80 + setCallCount, type: 'event', event: 'output', body: { output: 'SETBP ' + JSON.stringify(lines) + '\n' } });
      respond(m.seq, m.command, {
        breakpoints: lines.map((line, index) => ({ id: index + 1, verified: true, line })),
        setCallCount,
        receivedLines: lines,
      });
      return;
    }
    default:
      respond(m.seq, m.command, {});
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
`;

/** 从响应体读取合帧观测字段 */
function readObservation(body: Record<string, unknown> | undefined): {
  setCallCount: number;
  receivedLines: number[];
} {
  return {
    setCallCount: typeof body?.setCallCount === 'number' ? body.setCallCount : -1,
    receivedLines: Array.isArray(body?.receivedLines)
      ? (body.receivedLines as number[])
      : [],
  };
}

/** 读取输出中的断点合帧标记 */
function readSetBreakpointMarkers(text: string): string[] {
  return text.match(/SETBP \[[^\]]*\]/g) ?? [];
}

/** 等待条件成立（超时抛错） */
async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('等待条件超时');
}

describe('DapSessionManager 断点合帧', () => {
  let dir: string;
  let script: string;
  let program: string;
  let manager: DapSessionManager;

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'dap-batch-'));
    script = path.join(dir, 'fake-adapter.js');
    program = path.join(dir, 'main.py');
    writeFileSync(script, FAKE_ADAPTER_SOURCE, 'utf8');
    writeFileSync(program, 'print(1)\n', 'utf8');
  });

  beforeEach(() => {
    manager = new DapSessionManager();
  });

  afterEach(async () => {
    await manager.terminateAll();
  });

  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // info Windows 文件句柄延迟释放不影响测试结论
    }
  });

  /** 启动一个无初始断点的调试会话 */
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

  it('同轮同文件多断点合并为一次 setBreakpoints 且行号有序', async () => {
    await launch();
    const results = await Promise.all([
      manager.setBreakpoint('main.py', 3, undefined, undefined, 't1'),
      manager.setBreakpoint('main.py', 1, undefined, undefined, 't1'),
      manager.setBreakpoint('main.py', 2, undefined, undefined, 't1'),
    ]);
    for (const result of results) {
      const observation = readObservation(result);
      expect(observation.setCallCount).toBe(1);
      expect(observation.receivedLines).toEqual([1, 2, 3]);
    }
    // info 落定后输出只应出现一次合帧标记
    await waitFor(() => readSetBreakpointMarkers(manager.getOutput('t1').text).length >= 1);
    expect(readSetBreakpointMarkers(manager.getOutput('t1').text)).toEqual(['SETBP [1,2,3]']);
  });

  it('同轮跨文件按文件各发一次并保留返回映射', async () => {
    await launch();
    const [a, b] = await Promise.all([
      manager.setBreakpoint('a.py', 4, undefined, undefined, 't1'),
      manager.setBreakpoint('b.py', 9, undefined, undefined, 't1'),
    ]);
    expect(readObservation(a)).toEqual({ setCallCount: 1, receivedLines: [4] });
    expect(readObservation(b)).toEqual({ setCallCount: 2, receivedLines: [9] });
  });

  it('同轮设置与移除合并为最终状态只下发一次', async () => {
    await launch();
    const setPromise = manager.setBreakpoint('main.py', 5, undefined, undefined, 't1');
    const setOther = manager.setBreakpoint('main.py', 6, undefined, undefined, 't1');
    const removePromise = manager.removeBreakpoint('main.py', 5, 't1');
    const [setResult] = await Promise.all([setPromise, setOther, removePromise]);
    const observation = readObservation(setResult);
    expect(observation.setCallCount).toBe(1);
    expect(observation.receivedLines).toEqual([6]);
    expect(manager.listSourceBreakpoints('t1').map((item) => item.line)).toEqual([6]);
  });

  it('启动初始断点按文件合帧下发', async () => {
    await manager.launch({
      threadId: 't1',
      program,
      cwd: dir,
      customAdapter: { command: process.execPath, args: [script] },
      breakpoints: [
        { file: 'a.py', line: 1 },
        { file: 'a.py', line: 2 },
        { file: 'b.py', line: 5 },
      ],
      timeoutMs: 5000,
      processApproved: true,
    });
    await waitFor(() => readSetBreakpointMarkers(manager.getOutput('t1').text).length >= 2);
    const markers = readSetBreakpointMarkers(manager.getOutput('t1').text);
    expect(markers).toHaveLength(2);
    expect(markers).toContain('SETBP [1,2]');
    expect(markers).toContain('SETBP [5]');
  });
});
