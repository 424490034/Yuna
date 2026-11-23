/**
 * 守护进程 speech 模块：真实 worker 子进程的帧路由、隧道隔离与停止。
 * @jest-environment node
 */

import type { ModuleContext, ModuleTunnel } from '../../services/daemon/unified/module';
import { decodeMessage, encodeFrame, FrameDecoder, type SpeechFrame } from '../speechFrames';
import { speechDaemonModule } from '../speechDaemonModule';

/** worker 脚本：按帧协议回 JSON pong，用于验证双向路由 */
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
    const out = Buffer.from(JSON.stringify({ type: 'pong', id: header.id, echo: header.type }), 'utf8');
    const frame = Buffer.alloc(5 + out.length);
    frame.writeUInt32LE(1 + out.length, 0);
    frame[4] = 0;
    out.copy(frame, 5);
    process.stdout.write(frame);
  }
});
`;

/** 采集帧的测试隧道 */
class TestTunnel implements ModuleTunnel {
	readonly client = { connectionId: 'c1', pid: process.pid, build: 'test' };
	readonly frames: SpeechFrame[] = [];
	closed = false;
	#decoder = new FrameDecoder();
	#onData: ((chunk: Uint8Array) => void) | undefined;
	#onClose: (() => void) | undefined;

	/** 接收 daemon 回写的帧 */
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
		this.closed = true;
		this.#onClose?.();
	}

	/** 模拟客户端发来一帧 */
	fromClient(frame: SpeechFrame): void {
		this.#onData?.(encodeFrame(frame.header, frame.payload));
	}
}

/** 轮询等待条件成立 */
async function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (!predicate()) {
		if (Date.now() >= deadline) throw new Error('条件未在超时前成立');
		await new Promise<void>((resolve) => setTimeout(resolve, 20));
	}
}

/** 构造完整的环境变量字符串字典 */
function workerEnv(): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (typeof value === 'string') env[key] = value;
	}
	return env;
}

describe('speechDaemonModule', () => {
	it('在两条隧道间隔离并路由 worker 回复', async () => {
		const context: ModuleContext = {
			stateDir: process.cwd(),
			changed: () => undefined,
			unit: () => undefined,
		};
		const unit = await speechDaemonModule.open(context, {
			unitId: 'u1',
			scope: { kind: 'global' },
			key: 'tts:auto:auto',
			params: {
				command: [process.execPath, '-e', WORKER_SCRIPT],
				cwd: process.cwd(),
				env: workerEnv(),
			},
			client: { connectionId: 'c1', pid: process.pid, build: 'test' },
		});
		const first = new TestTunnel();
		const second = new TestTunnel();
		try {
			await unit.ready;
			unit.attach(first, undefined);
			unit.attach(second, undefined);
			first.fromClient({ header: { type: 'synthesize', id: 'req-1', text: 'hi' } });
			second.fromClient({ header: { type: 'synthesize', id: 'req-1', text: 'yo' } });
			await waitFor(() => first.frames.length > 0 && second.frames.length > 0);
			const firstReply = decodeMessage<{ type: string; id: string; echo: string }>(first.frames[0]!);
			const secondReply = decodeMessage<{ type: string; id: string; echo: string }>(second.frames[0]!);
			expect(firstReply).toEqual({ type: 'pong', id: 'req-1', echo: 'synthesize' });
			expect(secondReply).toEqual({ type: 'pong', id: 'req-1', echo: 'synthesize' });
			// pong 是终态消息，回复后路由应立即释放
			expect(unit.busy()).toBe(false);
		} finally {
			await unit.stop('测试结束');
		}
		expect(first.closed).toBe(true);
		expect(second.closed).toBe(true);
		expect(unit.busy()).toBe(false);
	});
});
