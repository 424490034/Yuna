/**
 * @jest-environment node
 */
// speech 模块端到端：真实 worker 启停、崩溃关闭隧道、重开与空闲停止。

import type { ModuleTunnel } from '../module';
import { SPEECH_MODULE_KIND } from '../../../../voice/speechFrames';
import {
  decodeMessage,
  encodeFrame,
  FrameDecoder,
  type SpeechFrame,
} from '../../../../voice/speechFrames';
import {
  createHarness,
  disposeHarness,
  isAlive,
  speechParams,
  unitByKey,
  waitFor,
  type Harness,
} from './helpers/moduleE2eHarness';

// worker 崩溃与重开需要更宽窗口
jest.setTimeout(30_000);

/** 真实 worker 脚本：按帧协议回 pong */
const WORKER_SCRIPT = `
let buf = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 4) {
    const size = buf.readUInt32LE(0);
    if (buf.length < 4 + size) break;
    const type = buf[4];
    const body = buf.subarray(5, 4 + size);
    buf = buf.subarray(4 + size);
    if (type !== 0) continue;
    const header = JSON.parse(body.toString('utf8'));
    const out = Buffer.from(JSON.stringify({ type: 'pong', id: header.id }), 'utf8');
    const frame = Buffer.alloc(5 + out.length);
    frame.writeUInt32LE(1 + out.length, 0);
    frame[4] = 0;
    out.copy(frame, 5);
    process.stdout.write(frame);
  }
});
setInterval(() => {}, 1000);
`;

/** 解析帧的客户端隧道 */
class FrameTunnel implements ModuleTunnel {
  /** 隧道归属客户端 */
  readonly client = { connectionId: `speech-${Date.now()}`, pid: process.pid, build: 'test' };
  /** 收到的帧 */
  readonly frames: SpeechFrame[] = [];
  /** 是否已关闭 */
  closed = false;
  /** 帧解码器 */
  readonly #decoder = new FrameDecoder();
  /** 上行回调 */
  #onData: ((chunk: Uint8Array) => void) | undefined;
  /** 关闭回调 */
  #onClose: (() => void) | undefined;

  /** 接收 daemon 下行帧 */
  send(data: string | Uint8Array): boolean {
    if (typeof data !== 'string') this.#decoder.push(data, (frame) => this.frames.push(frame));
    return true;
  }

  /** 无背压 */
  drained(): Promise<void> {
    return Promise.resolve();
  }

  /** 记录回调 */
  start(onData: (chunk: Uint8Array) => void, onClose: () => void): void {
    this.#onData = onData;
    this.#onClose = onClose;
  }

  /** 关闭隧道 */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.#onClose?.();
  }

  /** 模拟客户端发帧 */
  push(frame: SpeechFrame): void {
    this.#onData?.(encodeFrame(frame.header, frame.payload));
  }

  /** 查找指定类型的回复帧 */
  find(type: string, id: string): SpeechFrame | undefined {
    return this.frames.find(
      (frame) => frame.header.type === type && frame.header.id === id,
    );
  }
}

/** 读取单位当前状态 */
function stateOf(harness: Harness, unitId: string): string | undefined {
  return harness.table.list({ op: 'list' }).units.find((unit) => unit.id === unitId)?.state;
}

describe('speech 模块端到端恢复', () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await createHarness();
  });

  afterEach(async () => {
    await disposeHarness(harness);
  });

  // worker 崩溃时关闭隧道，随后可新建单位并恢复请求
  it('worker 崩溃后重开并空闲停止', async () => {
    const params = speechParams(harness.dir, WORKER_SCRIPT);
    const opened = await harness.table.open(harness.connection, {
      kind: SPEECH_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'tts:e2e:auto',
      params,
      awaitReady: true,
    });
    const firstPid = opened.unit.pids[0];
    expect(isAlive(firstPid)).toBe(true);
    const tunnel = new FrameTunnel();
    await harness.table.attach(opened.unit.id, undefined, tunnel);
    tunnel.push({ header: { type: 'ping', id: 'p1' } });
    await waitFor(() => tunnel.find('pong', 'p1') !== undefined);
    expect(decodeMessage(tunnel.find('pong', 'p1')!)).toEqual({ type: 'pong', id: 'p1' });

    const logs = await harness.table.logs({
      op: 'logs',
      unit: opened.unit.id,
      lines: 5,
      head: true,
      follow: false,
      timeoutMs: 0,
    });
    expect(logs.text).toContain('open');
    expect(logs.text).toContain('worker spawned');
    expect(logs.text).not.toContain(harness.dir);
    expect(unitByKey(harness, 'tts:e2e:auto')?.label).toContain('speech');

    process.kill(firstPid!, 'SIGKILL');
    await waitFor(() => {
      const state = stateOf(harness, opened.unit.id);
      return state === 'failed' || state === 'exited';
    });
    const crashed = harness.table.describe({ op: 'describe', unit: opened.unit.id }).unit;
    expect(crashed.exitReason).toBeTruthy();
    expect(crashed.pids).toEqual([]);
    expect(tunnel.closed).toBe(true);

    const again = await harness.table.open(harness.connection, {
      kind: SPEECH_MODULE_KIND,
      scope: { kind: 'global' },
      key: 'tts:e2e:auto',
      params,
      policy: { idleMs: 40 },
      awaitReady: true,
    });
    expect(again.created).toBe(true);
    const secondPid = again.unit.pids[0];
    expect(secondPid).toBeDefined();
    expect(secondPid).not.toBe(firstPid);
    expect(isAlive(secondPid)).toBe(true);
    const secondTunnel = new FrameTunnel();
    await harness.table.attach(again.unit.id, undefined, secondTunnel);
    secondTunnel.push({ header: { type: 'ping', id: 'p2' } });
    await waitFor(() => secondTunnel.find('pong', 'p2') !== undefined);

    if (!again.lease) throw new Error('expected lease');
    harness.table.release(harness.connection, again.lease);
    await waitFor(() => {
      const state = stateOf(harness, again.unit.id);
      return state === 'failed' || state === 'exited';
    });
    const stopped = harness.table.describe({ op: 'describe', unit: again.unit.id }).unit;
    expect(stopped.exitReason).toBe('idle');
    await waitFor(() => !isAlive(secondPid));
  });
});
